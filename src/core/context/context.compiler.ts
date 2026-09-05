import { v4 as uuidv4 } from "uuid";
import type { Repositories } from "../../db/repositories/index.js";
import { hashContent } from "../../db/repositories/draft.repo.js";
import { getRegisterStyle } from "../terms/register.rules.js";
import { FORBIDDEN_AI_CLICHES, DE_AI_STYLE_DIRECTIVES } from "../terms/deai.rules.js";
import type { Chapter, CanonEntity, TermbaseEntry, StoryBible, Project } from "../models/index.js";
import type { ContextReceipt } from "../../db/repositories/draft.repo.js";
import type { ContextSourceRecord } from "../models/context.types.js";
import { publicReceipt } from "./context.receipt.js";

export interface CompiledContext {
  projectId: string;
  chapterNumber: number;
  systemPrompt: string;
  continuityPrompt: string;
  entityDossiers: string;
  termbaseGlossary: string;
  chapterBlueprint: string;
  fullCompiledUserPrompt: string;
  tokenEstimates: {
    systemTokens: number;
    userTokens: number;
    totalTokens: number;
  };
}

export class ContextCompiler {
  constructor(private repos: Repositories) {}

  compileChapterContext(chapterId: string): CompiledContext {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);

    const project = this.repos.projects.getProject(chapter.project_id);
    if (!project) throw new Error(`Project ${chapter.project_id} not found`);

    const bible = this.repos.projects.getActiveStoryBible(chapter.project_id);
    if (!bible) throw new Error(`Active StoryBible not found for project ${chapter.project_id}`);

    // 1. Gather Register & Style Rules
    const register = getRegisterStyle(project.inspiration_tradition);
    const systemPrompt = this.buildSystemPrompt(project, bible, register);

    // 2. Gather Recent Continuity (last 1-2 chapters)
    const continuityPrompt = this.buildContinuityPrompt(project.id, chapter.chapter_number);

    // 3. Gather Entity Dossiers (Filtered to characters/locations active in this chapter)
    const entityDossiers = this.buildEntityDossiers(project.id, chapter.active_canon_ids);

    // 4. Gather Relevant Termbase
    const termbaseGlossary = this.buildTermbaseGlossary(project.id, chapter);

    // 5. Build Chapter Blueprint (Beats, Hook, Target words)
    const chapterBlueprint = this.buildChapterBlueprint(chapter);

    // 6. Assemble Full User Prompt
    const fullCompiledUserPrompt = [
      "=== PRECEDING CONTINUITY & CONTEXT ===",
      continuityPrompt,
      "\n=== ACTIVE CANON ENTITIES & DOSSIERS ===",
      entityDossiers,
      "\n=== LOCKED TERMINOLOGY & TRANSLATION GLOSSARY ===",
      termbaseGlossary,
      "\n=== CHAPTER WRITING BLUEPRINT & BEATS ===",
      chapterBlueprint,
      "\n=== DRAFTING INSTRUCTIONS ===",
      `Write Chapter ${chapter.chapter_number}: "${chapter.title}" in full, following the sequence of beats closely.`,
      `Target Word Count: approximately ${chapter.target_word_count} words.`,
      `Maintain rich sensory texture, authentic ${register.name} register, and end on the specified cliffhanger hook.`,
    ].join("\n");

    const totalSystemChars = systemPrompt.length;
    const totalUserChars = fullCompiledUserPrompt.length;
    const estTokens = Math.ceil((totalSystemChars + totalUserChars) / 4);

    return {
      projectId: project.id,
      chapterNumber: chapter.chapter_number,
      systemPrompt,
      continuityPrompt,
      entityDossiers,
      termbaseGlossary,
      chapterBlueprint,
      fullCompiledUserPrompt,
      tokenEstimates: {
        systemTokens: Math.ceil(totalSystemChars / 4),
        userTokens: Math.ceil(totalUserChars / 4),
        totalTokens: estTokens,
      },
    };
  }

  freezeReceipt(chapterId: string, providerOptions: Record<string, unknown> = {}): ContextReceipt {
    const compiled = this.compileChapterContext(chapterId);
    const chapter = this.repos.chapters.getChapter(chapterId)!;
    const sources = this.buildSourceRecords(chapter, compiled);
    const canonIds = this.repos.canon.listEntities(chapter.project_id).map((e) => e.active_revision_id).filter(Boolean).sort() as string[];
    const termIds = this.repos.termbase.listTerms(chapter.project_id).map((t) => t.active_revision_id).filter(Boolean).sort() as string[];
    return this.repos.runs.createReceipt({
      id: uuidv4(),
      project_id: chapter.project_id,
      chapter_id: chapter.id,
      plan_revision_id: chapter.active_plan_revision_id ?? null,
      canon_revision_set_hash: hashContent(canonIds.join(",")),
      termbase_revision_set_hash: hashContent(termIds.join(",")),
      sources_json: sources,
      system_message: compiled.systemPrompt,
      user_message: compiled.fullCompiledUserPrompt,
      provider_options: providerOptions,
    });
  }

  describeReceipt(receipt: ContextReceipt) {
    return publicReceipt(receipt);
  }

  private buildSourceRecords(chapter: Chapter, compiled: CompiledContext): ContextSourceRecord[] {
    const bible = this.repos.projects.getActiveStoryBible(chapter.project_id);
    const planText = `${chapter.title} ${chapter.summary} ${chapter.beats.map((b) => b.instruction).join(" ")}`;
    const sources: ContextSourceRecord[] = [];
    if (bible) {
      sources.push({
        id: bible.id,
        kind: "story_bible",
        included: true,
        reason: "active story bible",
        knowledgeScope: "premise",
        tokenEstimate: Math.ceil((bible.premise?.length || 0) / 4),
      });
    }
    sources.push({
      id: chapter.active_plan_revision_id || chapter.id,
      kind: "chapter_plan",
      included: true,
      reason: "committed or working plan",
      revisionId: chapter.active_plan_revision_id ?? null,
      knowledgeScope: "beats",
      tokenEstimate: compiled.tokenEstimates.userTokens,
    });
    const activeIds = chapter.active_canon_ids || [];
    const activeSet = new Set(activeIds);
    const emptyActiveCanon = activeIds.length === 0;
    for (const entity of this.repos.canon.listEntities(chapter.project_id)) {
      const referenced = !emptyActiveCanon && (activeSet.has(entity.id) || planText.includes(entity.name));
      sources.push({
        id: entity.id,
        kind: "canon",
        included: referenced,
        reason: emptyActiveCanon
          ? "active_canon_ids empty"
          : referenced ? "active in chapter" : "not referenced",
        dropReason: referenced
          ? undefined
          : emptyActiveCanon
            ? "empty active_canon_ids"
            : "not in chapter dossier",
        revisionId: entity.active_revision_id ?? null,
        knowledgeScope: "safe for writer",
      });
    }
    const chapterTerms = this.chapterRelevantTerms(chapter);
    const chapterTermIds = new Set(chapterTerms.map((term) => term.id));
    for (const term of this.repos.termbase.listTerms(chapter.project_id)) {
      const referenced = chapterTermIds.has(term.id);
      sources.push({
        id: term.id,
        kind: "term",
        included: referenced,
        reason: referenced ? "chapter-relevant glossary" : "not referenced in chapter",
        dropReason: referenced ? undefined : "not referenced in chapter",
        revisionId: term.active_revision_id ?? null,
        knowledgeScope: "termbase",
      });
    }
    for (const thread of this.repos.plot.listThreads(chapter.project_id)) {
      const pinned = (chapter.active_plot_thread_ids || []).includes(thread.id);
      sources.push({
        id: thread.id,
        kind: "plot_thread",
        included: pinned,
        reason: pinned ? "pinned on working plan" : "not pinned",
        dropReason: pinned ? undefined : "not current-chapter",
        knowledgeScope: "threads",
      });
    }
    sources.push({
      id: "prior-full-prose",
      kind: "prior_prose",
      included: false,
      reason: "token budget",
      dropReason: "kept last accepted summaries only",
      knowledgeScope: "continuity",
      truncated: true,
      tokenEstimate: 0,
    });
    return sources;
  }

  private buildSystemPrompt(project: Project, bible: StoryBible, register: ReturnType<typeof getRegisterStyle>): string {
    return `You are a master web fiction novelist specializing in ${project.genre} and high-quality ${register.name}.

Core Narrative Directives:
- Premise: ${bible.premise}
- Tone: ${bible.tone_guidelines}
- Register Guidelines: ${register.guidelines.join(" ")}

Anti-AI Prose & Style Invariants:
${DE_AI_STYLE_DIRECTIVES.map((d) => `- ${d}`).join("\n")}

Strictly Forbidden Clichés:
Do NOT use any of the following cliché phrases:
${FORBIDDEN_AI_CLICHES.map((c) => `"${c}"`).join(", ")}

Prose Rhythm:
${register.proseRhythm.map((line) => `- ${line}`).join("\n")}`;
  }

  private buildContinuityPrompt(projectId: string, currentChapterNumber: number): string {
    if (currentChapterNumber <= 1) {
      return "This is Chapter 1 (Opening Chapter of the novel). Establish the world, protagonist's current situation, and opening hook.";
    }

    const previousChapters = this.repos.chapters.listChapters(projectId)
      .filter((c) => c.chapter_number < currentChapterNumber)
      .slice(-2);

    if (previousChapters.length === 0) {
      return "Preceding chapter summaries not available.";
    }

    return previousChapters.map((c) => {
      const accepted = c.accepted_summary_revision_id
        ? this.repos.revisions.getRevision(c.accepted_summary_revision_id)
        : null;
      const summary = accepted?.payload.actual_summary
        ? String(accepted.payload.actual_summary)
        : `UNSETTLED planned outline only (not for continuation): ${c.summary}`;
      const hook = accepted?.payload.actual_hook ? String(accepted.payload.actual_hook) : c.cliffhanger_hook || "N/A";
      return `Chapter ${c.chapter_number}: "${c.title}"\nSummary: ${summary}\nEnding Hook: ${hook}`;
    }).join("\n\n");
  }

  private buildEntityDossiers(projectId: string, activeIds: string[]): string {
    if (!activeIds || activeIds.length === 0) {
      return "None specified. (No active_canon_ids on this chapter; entities were omitted rather than guessed.)";
    }

    const entities = this.repos.canon.getEntitiesByIds(activeIds);
    return this.formatEntities(entities);
  }

  private formatEntities(entities: CanonEntity[]): string {
    if (entities.length === 0) return "None specified.";

    return entities.map((e) => {
      const parts = [`- ${e.name} [${e.category.toUpperCase()}]`];
      if (e.power_level) parts.push(`Power Realm: ${e.power_level}`);
      if (e.role) parts.push(`Role: ${e.role}`);
      if (e.personality_traits.length) parts.push(`Traits: ${e.personality_traits.join(", ")}`);
      if (e.voice_description) parts.push(`Voice: ${e.voice_description}`);
      return parts.join(" | ");
    }).join("\n");
  }

  private chapterRelevantTerms(chapter: Chapter): TermbaseEntry[] {
    const haystack = [
      chapter.title,
      chapter.summary,
      chapter.cliffhanger_hook || "",
      ...(chapter.beats || []).map((beat) => `${beat.instruction} ${(beat.expected_characters || []).join(" ")}`),
    ].join(" ").toLowerCase();
    return this.repos.termbase.listTerms(chapter.project_id).filter((term) => {
      const needles = [term.english_translation, term.source_term, term.pinyin, term.concept_id]
        .filter(Boolean)
        .map((value) => String(value).toLowerCase());
      return needles.some((needle) => needle && haystack.includes(needle));
    });
  }

  private buildTermbaseGlossary(projectId: string, chapter: Chapter): string {
    void projectId;
    const terms = this.chapterRelevantTerms(chapter);
    if (terms.length === 0) return "No chapter-relevant termbase entries.";

    return terms.map((t) => {
      let line = `- ${t.concept_id}: Use "${t.english_translation}"`;
      if (t.source_term) line += ` (Orig: ${t.source_term})`;
      if (t.forbidden_substitutions?.length) {
        line += ` | NEVER translate as: [${t.forbidden_substitutions.join(", ")}]`;
      }
      return line;
    }).join("\n");
  }

  private buildChapterBlueprint(chapter: Chapter): string {
    const pov = chapter.pov_character_id 
      ? this.repos.canon.getEntity(chapter.pov_character_id)?.name || "Protagonist"
      : "Protagonist";

    let blueprint = `Chapter ${chapter.chapter_number}: "${chapter.title}"\n`;
    blueprint += `POV: ${pov}\n`;
    blueprint += `Target Word Count: ${chapter.target_word_count}\n`;
    blueprint += `Tension Level: ${chapter.tension_level} / 10\n`;
    blueprint += `Summary: ${chapter.summary}\n`;
    if (chapter.cliffhanger_hook) {
      blueprint += `Cliffhanger Ending Hook: ${chapter.cliffhanger_hook}\n`;
    }

    blueprint += "\nStructured Scene Beats to Execute in Sequence:\n";
    chapter.beats.forEach((b) => {
      blueprint += `[Beat ${b.order}] (${b.target_words} words): ${b.instruction}\n`;
    });

    return blueprint;
  }
}
