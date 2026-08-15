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
});
