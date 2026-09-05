import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createMemoryWorkflow, type WorkflowFixture } from "../helpers/workflow-fixture.js";
import { DraftRevisionService } from "../../src/core/draft/draft-revision.service.js";
import { DeterministicAuditor } from "../../src/core/audit/deterministic.auditor.js";
import { LlmAuditor } from "../../src/core/audit/llm.auditor.js";
import { RepairService } from "../../src/core/audit/repair.service.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import { ProviderError, type CompletionOptions, type ModelMessage } from "../../src/core/providers/types.js";
import { abortRunController } from "../../src/server/run-controller.js";

class AuditProvider extends MockProvider {
  readonly structuredCalls: Array<{ messages: ModelMessage[]; options?: CompletionOptions }> = [];
  readonly textCalls: Array<{ messages: ModelMessage[]; options?: CompletionOptions }> = [];
  onStructured?: () => void;
  onText?: () => void;

  override async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    this.structuredCalls.push({ messages, options });
    this.onStructured?.();
    return schema.parse({ passed: true, l2_score: 96, issues: [], summary: "audit passed" });
  }

  override async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    this.textCalls.push({ messages, options });
    this.onText?.();
    return "repaired prose";
  }
}

class BlockingAuditProvider extends AuditProvider {
  override async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    this.structuredCalls.push({ messages, options });
    return new Promise<T>((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => {
        reject(new ProviderError({ kind: "aborted", message: "audit cancelled", retryable: true }));
      }, { once: true });
    });
  }
}

class BlockingRepairProvider extends AuditProvider {
  override async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    this.textCalls.push({ messages, options });
    return new Promise<string>((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => {
        reject(new ProviderError({ kind: "aborted", message: "repair cancelled", retryable: true }));
      }, { once: true });
    });
  }
}

type MemoryFixture = Omit<WorkflowFixture, "dbPath" | "dir">;
const fixtures: MemoryFixture[] = [];

function createDraftFixture(): { fixture: MemoryFixture; chapterId: string; draftId: string } {
  const fixture = createMemoryWorkflow();
  fixtures.push(fixture);
  const project = fixture.repos.projects.createProject({ title: "Audit recovery", slug: `audit-${randomUUID()}` });
  const chapter = fixture.repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
  fixture.repos.chapters.saveWorkingPlan(chapter.id, {
    title: "Audit plan",
    summary: "A bounded audit chapter.",
    beats: [],
    target_word_count: 50,
  });
  new AuthoritativeCommitService(fixture.repos).commitChapterPlan(chapter.id);
  const draft = new DraftRevisionService(fixture.repos).saveRevision(chapter.id, {
    prose: "A complete chapter draft.",
    origin: "generated",
  });
  return { fixture, chapterId: chapter.id, draftId: draft.id };
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.close();
});

describe("audit and repair generation recovery", () => {
  it("records selected L2 provider settings and an immutable chapter receipt", async () => {
    const { fixture, draftId } = createDraftFixture();
    const provider = new AuditProvider();
    const runId = randomUUID();
    const audit = await new LlmAuditor(fixture.repos, provider).auditDraft(draftId, {
      completion: {
        runId,
        model: "audit-model",
        temperature: 0.21,
        reasoningEffort: "high",
        optionSelections: [{ id: "serviceTier", value: "flex" }],
      },
    });

    expect(audit.status).toBe("passed");
    expect(provider.structuredCalls[0]?.options).toMatchObject({
      model: "audit-model",
      temperature: 0.21,
      reasoningEffort: "high",
      optionSelections: [{ id: "serviceTier", value: "flex" }],
    });
    const run = fixture.repos.runs.getRun(runId)!;
    expect(run.stage).toBe("audit_l2");
    expect(run.model).toBe("audit-model");
    expect(run.context_receipt_id).toBeTruthy();
    expect(fixture.repos.runs.getReceipt(run.context_receipt_id!)?.provider_options).toMatchObject({
      model: "audit-model",
      temperature: 0.21,
      reasoningEffort: "high",
    });
  });

  it("does not persist a successful L2 result after cancellation", async () => {
    const { fixture, draftId } = createDraftFixture();
    const runId = randomUUID();
    const promise = new LlmAuditor(fixture.repos, new BlockingAuditProvider()).auditDraft(draftId, {
      completion: { runId, model: "slow-auditor" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(abortRunController(runId)).toBe(true);
    fixture.repos.runs.requestCancel(runId);

    const audit = await promise;
    expect(audit.status).toBe("failed");
    expect(fixture.repos.runs.getRun(runId)?.status).toBe("cancelled");
    expect(audit.status).not.toBe("passed");
    expect(audit.status).not.toBe("issues_found");
    expect(fixture.repos.drafts.listDraftsForChapter(fixture.repos.chapters.getChapter(fixture.repos.drafts.getDraft(draftId)!.chapter_id)!.id))
      .toHaveLength(1);
  });

  it("marks an L2 result failed when the plan changes during the provider call", async () => {
    const { fixture, chapterId, draftId } = createDraftFixture();
    const provider = new AuditProvider();
    provider.onStructured = () => {
      fixture.repos.chapters.saveWorkingPlan(chapterId, {
        title: "Changed during audit",
        summary: "The audit fingerprint must remain the original one.",
        beats: [],
        target_word_count: 50,
      });
      new AuthoritativeCommitService(fixture.repos).commitChapterPlan(chapterId);
    };

    const audit = await new LlmAuditor(fixture.repos, provider).auditDraft(draftId);
    expect(audit.status).toBe("failed");
    expect(audit.summary).toContain("discarded");
    expect(audit.plan_revision_id).not.toBe(fixture.repos.chapters.getChapter(chapterId)?.active_plan_revision_id);
    expect(fixture.repos.audits.listFindings(audit.id)).toHaveLength(0);
  });

  it("retains repair source provenance in the durable candidate and receipt", async () => {
    const { fixture, chapterId, draftId } = createDraftFixture();
    fixture.repos.termbase.createTerm({
      project_id: fixture.repos.chapters.getChapter(chapterId)!.project_id,
      concept_id: "qi",
      category: "cultivation_realm",
      english_translation: "Qi",
      forbidden_substitutions: ["magic energy"],
    });
    const parent = fixture.repos.drafts.getDraft(draftId)!;
    fixture.repos.drafts.saveWorkingProse(chapterId, "The mage used magic energy.", parent.id);
    const editedParent = new DraftRevisionService(fixture.repos).saveRevision(chapterId, {
      prose: "The mage used magic energy.",
      parentDraftId: parent.id,
      origin: "hand_edited",
    });
    const l1 = new DeterministicAuditor(fixture.repos).persistForDraft(editedParent.id);
    void l1;
    const finding = fixture.repos.audits.listFindings(fixture.repos.audits.latestL1(editedParent.id)!.id)[0]!;
    const runId = randomUUID();
    const candidate = await new RepairService(fixture.repos, new AuditProvider()).repairFinding(finding.id, {
      runId,
      model: "repair-model",
      temperature: 0.33,
    });

    expect(candidate.origin).toBe("repair");
    expect(candidate.parent_draft_id).toBe(editedParent.id);
    expect(candidate.run_id).toBe(runId);
    expect(fixture.repos.runs.getRun(runId)?.context_receipt_id).toBeTruthy();
    expect(fixture.repos.runs.getRun(runId)?.stage).toBe("repair");
    expect(fixture.repos.drafts.getDraft(editedParent.id)?.prose).toBe("The mage used magic energy.");
  });

  it("does not persist a repair candidate after cancellation", async () => {
    const { fixture, chapterId, draftId } = createDraftFixture();
    const parent = fixture.repos.drafts.getDraft(draftId)!;
    const finding = fixture.repos.audits.addFinding({
      audit_run_id: fixture.repos.audits.createRun({ draft_id: parent.id, layer: "l1", status: "issues_found" }).id,
      draft_id: parent.id,
      layer: "l1",
      type: "voice",
      severity: "warning",
      message: "Rewrite this passage",
      quoted_span: parent.prose,
      suggested_fix: "Use a sharper voice.",
    });
    const runId = randomUUID();
    const promise = new RepairService(fixture.repos, new BlockingRepairProvider()).repairFinding(finding.id, { runId });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(abortRunController(runId)).toBe(true);
    fixture.repos.runs.requestCancel(runId);
    await expect(promise).rejects.toMatchObject({ name: "ProviderError" });
    expect(fixture.repos.runs.getRun(runId)?.status).toBe("cancelled");
    expect(fixture.repos.drafts.listDraftsForChapter(chapterId)).toHaveLength(1);
  });
});
