import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage } from "../providers/types.js";
import { ChapterBeatSchema, type Chapter, type ChapterBeat } from "../models/index.js";

const ChapterOutlineResponseSchema = z.object({
  chapters: z.array(
    z.object({
      chapter_number: z.number().int().positive(),
      title: z.string().min(1),
      summary: z.string().min(1),
      pov_character_name: z.string(),
      target_word_count: z.number().int().min(500).max(10000).default(2000),
      tension_level: z.number().int().min(1).max(10).default(5),
      cliffhanger_hook: z.string().optional(),
      beats: z.array(ChapterBeatSchema).min(1).max(15),
      key_events: z.array(z.string()).min(1),
      active_canon_names: z.array(z.string()).default([]),
      active_plot_threads: z.array(z.string()).default([]),
    })
  ).min(1),
});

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

  async generateChapterOutlines(projectId: string, opts: GenerateOutlinesOptions): Promise<Chapter[]> {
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
      .map((c) => `Chapter ${c.chapter_number} (${c.title}): ${c.summary}`)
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

    const result = await this.provider.generateStructured(messages, ChapterOutlineResponseSchema, {
      temperature: 0.7,
    });

    const savedChapters: Chapter[] = [];

    for (const rawChapter of result.chapters) {
      // Resolve active canon entity IDs
      const canonNames = rawChapter.active_canon_names || [];
      const activeCanonIds = canonNames
        .map((name) => this.repos.canon.getEntityByName(projectId, name)?.id)
        .filter((id): id is string => Boolean(id));

      // Resolve POV character ID
      const povEntity = this.repos.canon.getEntityByName(projectId, rawChapter.pov_character_name);

      // Check if chapter already exists (update or create)
      const existing = this.repos.chapters.getChapterByNumber(projectId, rawChapter.chapter_number);
      if (existing) {
        const updated = this.repos.chapters.updateChapter(existing.id!, {
          title: rawChapter.title,
          summary: rawChapter.summary,
          pov_character_id: povEntity?.id || null,
          target_word_count: rawChapter.target_word_count,
          tension_level: rawChapter.tension_level,
          cliffhanger_hook: rawChapter.cliffhanger_hook || null,
          beats: rawChapter.beats,
          key_events: rawChapter.key_events,
          active_canon_ids: activeCanonIds,
          arc_id: opts.arcId || null,
          status: "outlined",
        })!;
        savedChapters.push(updated);
      } else {
        const created = this.repos.chapters.createChapter({
          project_id: projectId,
          arc_id: opts.arcId || null,
          chapter_number: rawChapter.chapter_number,
          title: rawChapter.title,
          summary: rawChapter.summary,
          pov_character_id: povEntity?.id || null,
          target_word_count: rawChapter.target_word_count,
          tension_level: rawChapter.tension_level,
          cliffhanger_hook: rawChapter.cliffhanger_hook || null,
          beats: rawChapter.beats,
          key_events: rawChapter.key_events,
          active_canon_ids: activeCanonIds,
          status: "outlined",
        });
        savedChapters.push(created);
      }
    }

    return savedChapters;
  }
}
