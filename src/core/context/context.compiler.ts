import type { Repositories } from "../../db/repositories/index.js";
import { getRegisterStyle } from "../terms/register.rules.js";
import { FORBIDDEN_AI_CLICHES, DE_AI_STYLE_DIRECTIVES } from "../terms/deai.rules.js";
import type { Chapter, CanonEntity, TermbaseEntry, StoryBible, PlotThread, Project } from "../models/index.js";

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
    const termbaseGlossary = this.buildTermbaseGlossary(project.id);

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
      `Maintain rich sensory texture, authentic cultivation register, and end on the specified cliffhanger hook.`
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
- Deliver visceral, tangible cultivation details (circulation of Qi in meridians, the smell of furnace herbs, the cold hum of spiritual treasures).
- Write gripping, dynamic combat with distinct momentum and spatial clarity.
- Ground character actions in concrete hierarchy and sect politics.`;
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
      return `Chapter ${c.chapter_number}: "${c.title}"\nSummary: ${c.summary}\nEnding Hook: ${c.cliffhanger_hook || "N/A"}`;
    }).join("\n\n");
  }

  private buildEntityDossiers(projectId: string, activeIds: string[]): string {
    if (!activeIds || activeIds.length === 0) {
      // Fallback to top characters
      const topEntities = this.repos.canon.listEntities(projectId).slice(0, 5);
      return this.formatEntities(topEntities);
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
      if (e.secrets.length) parts.push(`Secrets: ${e.secrets.join("; ")}`);
      return parts.join(" | ");
    }).join("\n");
  }

  private buildTermbaseGlossary(projectId: string): string {
    const terms = this.repos.termbase.listTerms(projectId);
    if (terms.length === 0) return "No locked termbase entries.";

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
