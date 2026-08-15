import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";
import { ContextCompiler } from "../../src/core/context/context.compiler.js";

describe("ContextCompiler (Unit)", () => {
  let db: DatabaseSync;
  let repos: Repositories;
  let compiler: ContextCompiler;

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    repos = createRepositories(db);
    compiler = new ContextCompiler(repos);
  });

  it("should compile a complete, token-budgeted prompt context for a chapter", () => {
    const project = repos.projects.createProject({
      title: "Context Test Novel",
      slug: "context-novel",
      inspiration_tradition: "translated_cultivation",
    });

    repos.projects.createStoryBible({
      project_id: project.id,
      premise: "An alchemist apprentice unlocks an ancient cauldron.",
      core_conflict: "Sect corruption and demonic beast incursions.",
      themes: ["Alchemy", "Perseverance"],
      tone_guidelines: "Methodical, immersive, authentic xianxia",
      serialization_hooks: ["Nine seals of the cauldron"],
      forbidden_tropes: ["Sudden power-ups"],
    });

    const protagonist = repos.canon.createEntity({
      project_id: project.id,
      category: "character",
      name: "Han Chen",
      power_level: "Qi Condensation Layer 4",
      role: "Protagonist",
      personality_traits: ["Cautious", "Observant"],
    });

    const elder = repos.canon.createEntity({
      project_id: project.id,
      category: "character",
      name: "Elder Gu Yan",
      power_level: "Foundation Establishment",
      role: "Antagonist",
      personality_traits: ["Greedy"],
    });

    repos.termbase.createTerm({
      project_id: project.id,
      concept_id: "dantian",
      category: "general",
      english_translation: "Dantian",
      forbidden_substitutions: ["Energy Center"],
    });

    const chapter = repos.chapters.createChapter({
      project_id: project.id,
      chapter_number: 1,
      title: "The Slag Pits",
      summary: "Han Chen cleans furnace slag and discovers an ancient artifact.",
      pov_character_id: protagonist.id,
      target_word_count: 2000,
      tension_level: 6,
      cliffhanger_hook: "The bronze shard dissolves into his Dantian.",
      active_canon_ids: [protagonist.id, elder.id],
      beats: [
        {
          id: "beat-1",
          order: 1,
          instruction: "Establish the sweltering heat of the medicine pavilion.",
          expected_characters: ["Han Chen"],
          target_words: 500,
        },
      ],
    });

    const compiled = compiler.compileChapterContext(chapter.id);

    expect(compiled.projectId).toBe(project.id);
    expect(compiled.chapterNumber).toBe(1);

    // System prompt checks
    expect(compiled.systemPrompt).toContain("Translated Xianxia / Cultivation");
    expect(compiled.systemPrompt).toContain("Anti-AI Prose & Style Invariants");

    // Dossiers checks
    expect(compiled.entityDossiers).toContain("Han Chen");
    expect(compiled.entityDossiers).toContain("Elder Gu Yan");
    expect(compiled.entityDossiers).toContain("Qi Condensation Layer 4");

    // Glossary checks
    expect(compiled.termbaseGlossary).toContain("Dantian");
    expect(compiled.termbaseGlossary).toContain("Energy Center");

    // Blueprint checks
    expect(compiled.chapterBlueprint).toContain("The Slag Pits");
    expect(compiled.chapterBlueprint).toContain("Target Word Count: 2000");
    expect(compiled.chapterBlueprint).toContain("[Beat 1]");

    // Token estimates
    expect(compiled.tokenEstimates.totalTokens).toBeGreaterThan(100);
  });
});
