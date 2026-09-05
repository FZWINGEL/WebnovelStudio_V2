import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";
import { DeterministicAuditor } from "../../src/core/audit/deterministic.auditor.js";

describe("DeterministicAuditor (Unit)", () => {
  let db: DatabaseSync;
  let repos: Repositories;
  let auditor: DeterministicAuditor;
  let projectId: string;
  let chapterId: string;

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    repos = createRepositories(db);
    auditor = new DeterministicAuditor(repos);

    const project = repos.projects.createProject({
      title: "Audit Test Project",
      slug: "audit-test",
    });
    projectId = project.id;

    // Add locked termbase entries
    repos.termbase.createTerm({
      project_id: projectId,
      concept_id: "nascent-soul",
      category: "cultivation_realm",
      english_translation: "Nascent Soul",
      forbidden_substitutions: ["Origin Baby", "Infant Soul"],
    });

    const chapter = repos.chapters.createChapter({
      project_id: projectId,
      chapter_number: 1,
      title: "Test Chapter",
      summary: "A test chapter for audit checks.",
      target_word_count: 500,
    });
    chapterId = chapter.id;
  });

  it("should detect forbidden term substitutions", () => {
    const badProse = "The grand elder broke through to the Origin Baby realm after 500 years of secluded cultivation.";
    const result = auditor.auditDraft(chapterId, badProse);

    expect(result.passed).toBe(false); // Critical termbase error
    const termIssue = result.issues.find((i) => i.type === "termbase");
    expect(termIssue).toBeDefined();
    expect(termIssue?.severity).toBe("critical");
    expect(termIssue?.message).toContain("Origin Baby");
  });

  it("should detect banned AI clichés", () => {
    const clichéProse = "Little did he know, his eyes widened in shock as the spiritual beast roared with a testament to fury.";
    const result = auditor.auditDraft(chapterId, clichéProse);

    const clichéIssues = result.issues.filter((i) => i.type === "forbidden_phrase");
    expect(clichéIssues.length).toBeGreaterThanOrEqual(2);
    expect(clichéIssues.some((i) => i.message.includes("little did he know"))).toBe(true);
    expect(clichéIssues.some((i) => i.message.includes("eyes widened in shock"))).toBe(true);
  });

  it("should pass clean prose without issues", () => {
    const cleanProse = `Han Chen sat cross-legged on the cold stone floor, guiding strands of spiritual energy through his meridians.
Within his Dantian, the nascent flame of his cultivation flickered in steady rhythm. After an hour of patient breathing,
he opened his eyes and inspected the bronze cauldron resting beside him. Its surface was cool, etched with dragon talismans.`;

    const result = auditor.auditDraft(chapterId, cleanProse);
    const criticals = result.issues.filter((i) => i.severity === "critical");
    expect(criticals.length).toBe(0);
    expect(result.passed).toBe(true);
  });

  it("warns when a beat is not covered", () => {
    repos.chapters.updateChapter(chapterId, {
      beats: [{
        id: "beat-furnace",
        order: 1,
        instruction: "The furnace explodes in the slag pits",
        expected_characters: ["Han Chen"],
        target_words: 200,
      }],
    });
    const prose = Array.from({ length: 40 }, () => "Rain tapped the courtyard tiles while laundry dried on the line.").join(" ");
    const result = auditor.auditDraft(chapterId, prose);
    const issue = result.issues.find((item) => item.type === "beat_coverage");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("warning");
  });

  it("warns when a pinned thread is overdue", () => {
    const thread = repos.plot.createThread({
      project_id: projectId,
      title: "Missing cauldron seal",
      description: "The ninth seal remains unbroken.",
      category: "mystery",
      status: "open",
      introduced_chapter: 1,
      target_resolution_chapter: 1,
    });
    repos.chapters.updateChapter(chapterId, {
      chapter_number: 2,
      active_plot_thread_ids: [thread.id],
    });
    const prose = Array.from({ length: 40 }, () => "Han Chen walked the quiet outer yard and counted stones.").join(" ");
    const result = auditor.auditDraft(chapterId, prose);
    const issue = result.issues.find((item) => item.type === "thread_deadline");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("warning");
  });

  it("blocks an unambiguous dead-character appearance", () => {
    const dead = repos.canon.createEntity({
      project_id: projectId,
      category: "character",
      name: "Elder Gu Yan",
      role: "Antagonist",
      status: "dead",
    });
    repos.chapters.updateChapter(chapterId, {
      active_canon_ids: [dead.id],
      beats: [{
        id: "beat-dead",
        order: 1,
        instruction: "Elder Gu Yan lectures in the hall",
        expected_characters: ["Elder Gu Yan"],
        target_words: 200,
      }],
    });
    const prose = Array.from({ length: 30 }, () => "Elder Gu Yan walked into the hall and raised his hand.").join(" ");
    const result = auditor.auditDraft(chapterId, prose);
    const issue = result.issues.find((item) => item.type === "dead_character");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("critical");
    expect(result.passed).toBe(false);
  });

  it("blocks a structured possession contradiction", () => {
    const hero = repos.canon.createEntity({
      project_id: projectId,
      category: "character",
      name: "Han Chen",
      role: "Protagonist",
      status: "alive",
    });
    const rival = repos.canon.createEntity({
      project_id: projectId,
      category: "character",
      name: "Gu Yan",
      role: "Antagonist",
      status: "alive",
      attributes: { possessions: ["Divine Cauldron"] },
    });
    repos.canon.createEntity({
      project_id: projectId,
      category: "item",
      name: "Divine Cauldron",
      attributes: { owner_id: hero.id },
    });
    repos.chapters.updateChapter(chapterId, {
      active_canon_ids: [hero.id, rival.id],
    });
    const prose = Array.from({ length: 40 }, () => "Han Chen inspected the quiet courtyard stones and said nothing.").join(" ");
    const result = auditor.auditDraft(chapterId, prose);
    const issue = result.issues.find((item) => item.type === "possession");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("critical");
    expect(result.passed).toBe(false);
  });

  it("counts CJK graphemes from project target_language", () => {
    repos.projects.updateProject(projectId, { target_language: "zh" });
    const prose = "测".repeat(100);
    repos.chapters.updateChapter(chapterId, { target_word_count: 200 });
    const result = auditor.auditDraft(chapterId, prose);
    expect(result.word_count).toBe(100);
    const lengthIssue = result.issues.find((item) => item.type === "word_count");
    expect(lengthIssue?.message).toMatch(/characters/);
  });
});
