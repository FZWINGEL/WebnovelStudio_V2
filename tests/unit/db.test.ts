import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";

describe("SQLite Repositories (Unit)", () => {
  let db: DatabaseSync;
  let repos: Repositories;

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    repos = createRepositories(db);
  });

  it("should create and retrieve a project with active story bible", () => {
    const project = repos.projects.createProject({
      title: "Path of the Azure Cauldron",
      slug: "azure-cauldron",
      genre: "cultivation",
      inspiration_tradition: "translated_cultivation",
    });

    expect(project.id).toBeDefined();
    expect(project.title).toBe("Path of the Azure Cauldron");

    const bible = repos.projects.createStoryBible({
      project_id: project.id,
      premise: "An alchemist apprentice discovers an ancient purification cauldron.",
      core_conflict: "Defending against corrupt sect elders.",
      themes: ["Perseverance", "Dao of Alchemy"],
      tone_guidelines: "Detailed progression, crisp combat",
      serialization_hooks: ["The nine seals of the cauldron"],
      forbidden_tropes: ["Sudden instant power-ups"],
    });

    expect(bible.id).toBeDefined();
    expect(bible.is_active).toBe(true);

    const activeBible = repos.projects.getActiveStoryBible(project.id);
    expect(activeBible?.id).toBe(bible.id);
    expect(activeBible?.themes).toContain("Perseverance");
  });

  it("should manage canon entities and termbase entries", () => {
    const project = repos.projects.createProject({
      title: "Test Novel",
      slug: "test-novel",
    });

    // Canon Entity
    const character = repos.canon.createEntity({
      project_id: project.id,
      category: "character",
      name: "Han Chen",
      power_level: "Qi Condensation Layer 4",
      role: "Protagonist",
      personality_traits: ["Cautious", "Tenacious"],
    });

    expect(character.id).toBeDefined();
    expect(character.name).toBe("Han Chen");

    const fetchedChar = repos.canon.getEntityByName(project.id, "han chen");
    expect(fetchedChar?.id).toBe(character.id);

    // Termbase
    const term = repos.termbase.createTerm({
      project_id: project.id,
      concept_id: "nascent-soul",
      category: "cultivation_realm",
      english_translation: "Nascent Soul",
      forbidden_substitutions: ["Origin Baby", "Infant Soul"],
    });

    expect(term.id).toBeDefined();
    const fetchedTerm = repos.termbase.getTermByConcept(project.id, "nascent-soul");
    expect(fetchedTerm?.english_translation).toBe("Nascent Soul");
    expect(fetchedTerm?.forbidden_substitutions).toContain("Origin Baby");
  });

  it("should create chapter outlines, beats, and drafts", () => {
    const project = repos.projects.createProject({
      title: "Test Novel",
      slug: "test-novel-2",
    });

    const chapter = repos.chapters.createChapter({
      project_id: project.id,
      chapter_number: 1,
      title: "The Slag Trenches",
      summary: "Han Chen cleans furnace slag and finds an ancient shard.",
      target_word_count: 2000,
      beats: [
        {
          id: "beat-1",
          order: 1,
          instruction: "Establish the harsh slag pit environment.",
          expected_characters: ["Han Chen"],
          target_words: 500,
        },
      ],
    });

    expect(chapter.id).toBeDefined();
    expect(chapter.chapter_number).toBe(1);
    expect(chapter.beats.length).toBe(1);

    const draft = repos.chapters.createDraft({
      chapter_id: chapter.id,
      prose: "The sun was blistering above the basalt furnace pits...",
      word_count: 500,
      model_name: "mock",
    });

    expect(draft.id).toBeDefined();
    expect(draft.version).toBe(1);

    repos.chapters.approveDraft(draft.id);
    const approved = repos.chapters.getApprovedDraft(chapter.id);
    expect(approved?.id).toBe(draft.id);

    const updatedChapter = repos.chapters.getChapter(chapter.id);
    expect(updatedChapter?.status).toBe("approved");
    expect(updatedChapter?.approved_draft_id).toBe(draft.id);
  });
});
