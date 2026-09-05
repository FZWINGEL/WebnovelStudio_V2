import { describe, it, expect } from "vitest";
import { createMemoryWorkflow } from "../helpers/workflow-fixture.js";
import { DeterministicAuditor } from "../../src/core/audit/deterministic.auditor.js";
import { RepairService } from "../../src/core/audit/repair.service.js";
import { DraftRevisionService } from "../../src/core/draft/draft-revision.service.js";
import { WorkflowConflictError } from "../../src/db/errors.js";

describe("RepairService", () => {
  it("writes one candidate repair revision without overwriting the parent", async () => {
    const fx = createMemoryWorkflow();
    const project = fx.repos.projects.createProject({ title: "Repair", slug: `repair-${Date.now()}` });
    fx.repos.termbase.createTerm({
      project_id: project.id,
      concept_id: "nascent-soul",
      category: "cultivation_realm",
      english_translation: "Nascent Soul",
      forbidden_substitutions: ["Origin Baby"],
    });
    const chapter = fx.repos.chapters.createWorkspace({
      project_id: project.id,
      chapter_number: 1,
    });
    const original = "The elder named the breakthrough Origin Baby before the sect assembled.";
    const parent = new DraftRevisionService(fx.repos).saveRevision(chapter.id, {
      prose: original,
      origin: "generated",
    });
    const auditor = new DeterministicAuditor(fx.repos);
    auditor.persistForDraft(parent.id);
    const l1 = fx.repos.audits.latestL1(parent.id)!;
    const finding = fx.repos.audits.listFindings(l1.id).find((row) => row.type === "termbase");
    expect(finding).toBeDefined();

    const repair = new RepairService(fx.repos, fx.provider);
    const candidate = await repair.repairFinding(finding!.id);

    expect(candidate.origin).toBe("repair");
    expect(candidate.parent_draft_id).toBe(parent.id);
    expect(candidate.id).not.toBe(parent.id);
    expect(fx.repos.drafts.getDraft(parent.id)?.prose).toBe(original);
    expect(candidate.prose).not.toBe(original);
    expect(repair.repairOfferedFor(parent.id)).toBe(true);

    await expect(repair.repairFinding(finding!.id)).rejects.toMatchObject({
      code: "REPAIR_ALREADY_OFFERED",
    } satisfies Partial<WorkflowConflictError>);
    fx.close();
  });
});
