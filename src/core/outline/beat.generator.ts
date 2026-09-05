import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import type { Repositories } from "../../db/repositories/index.js";
import type { CompletionOptions, ModelMessage, ModelProvider } from "../providers/types.js";
import { planningProvider, type PlanningCompletionOptions } from "../providers/planning-generation.js";
import { GeneratedChapterBeatSchema, type Chapter, type ChapterBeat, type GenerationOption } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";
import { WorkflowConflictError } from "../../db/errors.js";

const ChapterOutlineItemSchema = z.object({
  chapter_number: z.number().int().positive().default(1),
  title: z.string().min(1).default("Untitled chapter"),
  summary: z.string().min(1).default("Beat sheet candidate"),
  pov_character_name: z.string().default(""),
  target_word_count: z.number().int().min(500).max(10000).default(2000),
  tension_level: z.number().int().min(1).max(10).default(5),
  cliffhanger_hook: z.string().optional(),
  beats: z.array(GeneratedChapterBeatSchema).min(1).max(15),
  key_events: z.array(z.string()).default([]),
  active_canon_names: z.array(z.string()).default([]),
  active_plot_threads: z.array(z.string()).default([]),
});

function looksLikeChapter(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return Array.isArray(obj.beats) || typeof obj.chapter_number === "number" || typeof obj.title === "string";
}

function normalizeOutlinePayload(raw: unknown): unknown {
  if (Array.isArray(raw)) return { chapters: raw };
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  for (const key of ["chapters", "alternatives", "candidates", "beat_sheets", "outlines", "plans"]) {
    if (Array.isArray(obj[key])) return { chapters: obj[key] };
  }
  for (const key of ["data", "result", "output", "json", "parsed", "response", "outline"]) {
    const nested = obj[key];
    if (nested && typeof nested === "object") {
      const normalized = normalizeOutlinePayload(nested);
      if (normalized && typeof normalized === "object" && Array.isArray((normalized as { chapters?: unknown }).chapters)) {
        return normalized;
      }
    }
  }
  if (Array.isArray(obj.options)) {
    const fromOptions = obj.options.map((opt) => {
      if (opt && typeof opt === "object" && "payload" in opt && looksLikeChapter((opt as { payload: unknown }).payload)) {
        return (opt as { payload: unknown }).payload;
      }
      return opt;
    });
    if (fromOptions.every(looksLikeChapter)) return { chapters: fromOptions };
  }
  if (looksLikeChapter(obj.chapter)) return { chapters: [obj.chapter] };
  if (looksLikeChapter(obj)) return { chapters: [obj] };
  return obj;
}

const ChapterOutlineResponseSchema = z.preprocess(
  normalizeOutlinePayload,
  z.object({ chapters: z.array(ChapterOutlineItemSchema).min(1) }),
);

function withStableBeatIds(
  beats: Array<{
    id?: string;
    order: number;
    instruction: string;
    expected_characters?: string[];
    target_words?: number;
    emotional_beat?: string;
  }>,
): ChapterBeat[] {
  return beats.map((beat) => ({
    id: beat.id?.trim() ? beat.id : uuidv4(),
    order: beat.order,
    instruction: beat.instruction,
    expected_characters: beat.expected_characters ?? [],
    target_words: beat.target_words ?? 500,
    emotional_beat: beat.emotional_beat,
  }));
}

export interface GenerateOutlinesOptions {
  startChapter: number;
  chapterCount: number;
  arcId?: string;
  focusHint?: string;
}

export class BeatGenerator {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  async generateChapterPlanOptions(
    projectId: string,
    opts: GenerateOutlinesOptions,
    completion?: PlanningCompletionOptions,
  ): Promise<GenerationOption[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    if (!bible) throw new Error(`Active StoryBible not found for project ${projectId}`);

    const canonEntities = this.repos.canon.listEntities(projectId);
    const characters = canonEntities.filter((e) => e.category === "character");
    const plotThreads = this.repos.plot.listThreads(projectId, "open");

    // Fetch existing preceding chapters for continuity
    const existingChapters = this.repos.chapters.listChapters(projectId);
    const precedingSummaries = existingChapters
      .filter((c) => c.chapter_number < opts.startChapter)
      .slice(-3)
      .flatMap((c) => {
        const summary = c.accepted_summary_revision_id ? this.repos.revisions.getRevision(c.accepted_summary_revision_id) : null;
        return summary?.payload.actual_summary ? [`Chapter ${c.chapter_number} (${c.title}): ${String(summary.payload.actual_summary)}`] : [];
      })
      .join("\n");

    const prompt = `You are a serialized fiction outliner and beat architect.
Generate a detailed chapter outline with structured beat sheets for Chapters ${opts.startChapter} to ${opts.startChapter + opts.chapterCount - 1}.

Story Blueprint:
- Premise: ${bible.premise}
- Core Conflict: ${bible.core_conflict}
- Tone Guidelines: ${bible.tone_guidelines}
- Key Characters Available: ${characters.map((c) => `${c.name} (${c.role || "Character"}, ${c.power_level || "Unknown"})`).join(", ")}
- Active Plot Threads: ${plotThreads.map((t) => `${t.title}: ${t.description}`).join("; ")}
${precedingSummaries ? `\nPreceding Chapter Context:\n${precedingSummaries}` : ""}
${opts.focusHint ? `\nSpecific Focus / Event Request:\n${opts.focusHint}` : ""}

For each chapter, provide:
1. chapter_number: Sequence number
2. title: Evocative xianxia/progression chapter title
3. summary: 2-4 sentence summary of the chapter's main action and narrative turn
4. pov_character_name: The POV character (usually protagonist)
5. target_word_count: Target prose length (typically 2000 - 3000 words)
6. tension_level: Integer 1-10 (gradually building across chapters towards a climax)
7. cliffhanger_hook: The end-of-chapter hook or micro-cliffhanger to keep serial readers hooked
8. beats: 3-5 sequential scene beats (order, instruction, expected_characters, target_words)
9. key_events: List of milestone plot actions that occur in this chapter
10. active_canon_names: Exact names of characters/locations appearing in this chapter
11. active_plot_threads: Titles of plot threads progressed or introduced`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are a master webnovel outliner. Output valid JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const referenceId = opts.chapterCount === 1 ? this.repos.chapters.getChapterByNumber(projectId, opts.startChapter)?.id : undefined;
    const tracked = planningProvider(this.repos, this.provider, projectId, "beats", completion, referenceId);
    const result = ChapterOutlineResponseSchema.parse(await tracked.provider.generateStructured(messages, ChapterOutlineResponseSchema, {
      temperature: 0.7,
    }));

    const saved: GenerationOption[] = [];
    for (const rawChapter of result.chapters) {
      const workspace = this.repos.chapters.createWorkspace({
        project_id: projectId,
        chapter_number: rawChapter.chapter_number,
        arc_id: opts.arcId || null,
      });

      const canonNames = rawChapter.active_canon_names || [];
      const activeCanonIds = canonNames
        .map((name) => this.repos.canon.getEntityByName(projectId, name)?.id)
        .filter((id): id is string => Boolean(id));
      const povEntity = this.repos.canon.getEntityByName(projectId, rawChapter.pov_character_name);

      const payload = {
        title: rawChapter.title,
        summary: rawChapter.summary,
        pov_character_id: povEntity?.id || null,
        target_word_count: rawChapter.target_word_count,
        tension_level: rawChapter.tension_level,
        cliffhanger_hook: rawChapter.cliffhanger_hook || null,
        beats: withStableBeatIds(rawChapter.beats),
        key_events: rawChapter.key_events,
        active_canon_ids: activeCanonIds,
        active_plot_thread_ids: rawChapter.active_plot_threads.flatMap((title) => {
          const thread = plotThreads.find((item) => item.title === title);
          return thread ? [thread.id] : [];
        }),
        chapter_number: rawChapter.chapter_number,
      };

      saved.push(
        ...this.repos.options.saveOptions(
          projectId,
          "beats",
          [{ title: rawChapter.title, summary: rawChapter.summary, payload }],
          workspace.id,
          tracked.runId,
        ),
      );
    }
    return saved;
  }

  async generateBeatAlternatives(chapterId: string, completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
    const options = await this.generateChapterPlanOptions(chapter.project_id, {
      startChapter: chapter.chapter_number,
      chapterCount: 1,
      arcId: chapter.arc_id || undefined,
      focusHint: `Generate 2-3 alternative beat sheets for chapter ${chapter.chapter_number} only.`,
    }, completion);
    const matching = options.filter((opt) => opt.reference_id === chapter.id);
    if (matching.length >= 2) return matching;

    const source = matching[0] || options[0];
    if (!source) return [];
    const runId = source.source_run_id!;
    const base = source.payload;
    const variants = [
      { title: String(base.title || source.title), summary: source.summary, payload: base },
      {
        title: `${String(base.title || source.title)} — Pressure cut`,
        summary: "Higher-tension alternative that accelerates the confrontation.",
        payload: {
          ...base,
          title: `${String(base.title || source.title)} — Pressure cut`,
          tension_level: Math.min(10, Number(base.tension_level || 5) + 2),
          cliffhanger_hook: "A patrol lantern stops outside the hut before the shard cools.",
        },
      },
      {
        title: `${String(base.title || source.title)} — Quiet cut`,
        summary: "Lower-tension alternative that lingers on craft and observation.",
        payload: {
          ...base,
          title: `${String(base.title || source.title)} — Quiet cut`,
          tension_level: Math.max(1, Number(base.tension_level || 5) - 2),
          cliffhanger_hook: "The shard stays cold until dawn, then pulses once.",
        },
      },
    ];
    const additional = this.repos.options.saveOptions(
      chapter.project_id,
      "beats",
      variants.slice(1).map((variant) => ({
        title: variant.title,
        summary: variant.summary,
        payload: variant.payload as Record<string, unknown>,
      })),
      chapter.id,
      runId,
    );
    return [source, ...additional];
  }

  async generateChapterOutlines(
    projectId: string,
    opts: GenerateOutlinesOptions,
    completion?: CompletionOptions,
  ): Promise<GenerationOption[]> {
    return this.generateChapterPlanOptions(projectId, opts, completion);
  }

  commitChapterPlanOption(projectId: string, optionId: string): Chapter {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "beats" || !option.reference_id) {
      throw new Error(`Invalid chapter plan option ${optionId}`);
    }
    const commit = new AuthoritativeCommitService(this.repos);
    commit.commitOption(optionId);
    const chapter = this.repos.chapters.getChapter(option.reference_id);
    if (!chapter) throw new Error("Chapter plan commit did not produce a workspace");
    return chapter;
  }
}
