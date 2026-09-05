import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createMemoryWorkflow } from "../helpers/workflow-fixture.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import type { CompletionOptions, ModelMessage } from "../../src/core/providers/types.js";
import { SettlementService } from "../../src/core/sync/settlement.service.js";
import { ContinuationService } from "../../src/core/story/continuation.service.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { WorkflowConflictError } from "../../src/db/errors.js";

class SettlementMockProvider extends MockProvider {
  override async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    if (messages.some((message) => message.content.includes("continuity settlement analyzer"))) {
      return schema.parse({
        summary: {
          actual_summary: "Han Chen crosses the furnace trenches and advances the cauldron mystery.",
          actual_hook: "The shard answers from within his dantian.",
          quoted_evidence: "The sun hung like an iron brand above the jagged peaks of the Azure Cloud Sect.",
        },
        proposals: [],
      });
    }
    return super.generateStructured(messages, schema, options);
  }
}

class GatedSettlementProvider extends SettlementMockProvider {
  readonly started: Promise<void>;
  private resolveStarted!: () => void;
  private resolveResponse!: () => void;
  private responseReady: Promise<void>;

  constructor() {
    super();
    this.started = new Promise((resolve) => { this.resolveStarted = resolve; });
    this.responseReady = new Promise((resolve) => { this.resolveResponse = resolve; });
  }

  release(): void {
    this.resolveResponse();
  }

  override async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    if (messages.some((message) => message.content.includes("continuity settlement analyzer"))) {
      this.resolveStarted();
      await this.responseReady;
    }
    return super.generateStructured(messages, schema, options);
  }
}

function approvedChapter() {
  const fixture = createMemoryWorkflow();
  const project = fixture.repos.projects.createProject({ title: "Settlement", slug: `settlement-${Date.now()}` });
  const chapter = fixture.repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
  const draft = fixture.repos.drafts.createDraft({
    chapter_id: chapter.id,
    prose: "The sun hung like an iron brand above the jagged peaks of the Azure Cloud Sect.",
    word_count: 15,
    model_name: "mock",
    origin: "hand_edited",
  });
  fixture.repos.chapters.approveDraft(draft.id);
  return { fixture, project, chapter: fixture.repos.chapters.getChapter(chapter.id)!, draft: fixture.repos.chapters.getDraft(draft.id)! };
}

describe("settlement safety", () => {
  it("freezes the settlement request and receipt before awaiting the provider", async () => {
    const setup = approvedChapter();
    const provider = new GatedSettlementProvider();
    const pending = new SettlementService(setup.fixture.repos, provider).analyze(
      setup.chapter.id,
      setup.draft.id,
      "live",
      { runId: "settlement-trace-run", temperature: 0.15 },
    );
    await provider.started;

    const run = setup.fixture.repos.runs.getRun("settlement-trace-run");
    expect(run?.status).toBe("running");
    expect(run?.context_receipt_id).toEqual(expect.any(String));
    expect(run?.frozen_request.messages).toBeTruthy();
    const receipt = setup.fixture.repos.runs.getReceipt(run!.context_receipt_id!);
    expect(receipt?.user_message).toContain(setup.draft.prose);
    expect(receipt?.provider_options.temperature).toBe(0.15);

    provider.release();
    expect((await pending).status).toBe("completed");
    setup.fixture.close();
  });

  it("does not persist a late analyzer result after the tracked run is stopped", async () => {
    const setup = approvedChapter();
    const provider = new GatedSettlementProvider();
    const pending = new SettlementService(setup.fixture.repos, provider).analyze(
      setup.chapter.id,
      setup.draft.id,
      "live",
      { runId: "settlement-cancel-run" },
    );
    await provider.started;
    expect(setup.fixture.repos.runs.requestCancel("settlement-cancel-run")?.status).toBe("cancelled");
    provider.release();

    const result = await pending;
    expect(result.status).toBe("failed");
    expect(setup.fixture.repos.settlements.listForChapter(setup.chapter.id)).toHaveLength(0);
    setup.fixture.close();
  });

  it("uses provider output and binds the result to the approved draft", async () => {
    const setup = approvedChapter();
    const provider = new SettlementMockProvider();
    const result = await new SettlementService(setup.fixture.repos, provider).analyze(setup.chapter.id, setup.draft.id);

    expect(result.status).toBe("completed");
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.source_draft_id).toBe(setup.draft.id);
    expect(result.proposals[0]?.payload.source_draft_id).toBe(setup.draft.id);
    expect(result.proposals[0]?.quoted_evidence).toContain("The sun hung");
    setup.fixture.close();
  });

  it("rejects a summary or continuation when its approved source is stale", () => {
    const setup = approvedChapter();
    const settlement = new SettlementService(setup.fixture.repos, new SettlementMockProvider());
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "The first approved events." });

    const replacement = setup.fixture.repos.drafts.createDraft({
      chapter_id: setup.chapter.id,
      prose: "A replacement draft changes the chapter's events.",
      word_count: 7,
      model_name: "mock",
      origin: "hand_edited",
    });
    setup.fixture.repos.chapters.approveDraft(replacement.id);
    expect(settlement.continueGate(setup.chapter.id).code).toBe("STALE_SETTLEMENT");
    expect(() => settlement.commitManualSummary(setup.chapter.id, { actual_summary: "" })).toThrow(WorkflowConflictError);
    setup.fixture.close();
  });

  it("allows explicit dismissal of stale analyzer proposals after replacing a draft", () => {
    const setup = approvedChapter();
    const settlement = new SettlementService(setup.fixture.repos, new SettlementMockProvider());
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "The first approved events." });
    const stale = setup.fixture.repos.settlements.addProposal({
      project_id: setup.project.id,
      chapter_id: setup.chapter.id,
      source_draft_id: setup.draft.id,
      origin: "analyzer",
      kind: "thread_status",
      criticality: "continuity_critical",
      payload: { thread_id: "historical-thread", status: "progressing" },
      quoted_evidence: setup.draft.prose,
      confidence: 1,
      decision: "pending",
      decision_note: null,
      prior_revision_id: null,
      resulting_revision_id: null,
    });
    const historicalAccepted = setup.fixture.repos.settlements.addProposal({
      project_id: setup.project.id,
      chapter_id: setup.chapter.id,
      source_draft_id: setup.draft.id,
      origin: "analyzer",
      kind: "thread_status",
      criticality: "continuity_critical",
      payload: { thread_id: "historical-thread", status: "progressing" },
      quoted_evidence: setup.draft.prose,
      confidence: 1,
      decision: "accepted",
      decision_note: "Accepted before the replacement draft.",
      prior_revision_id: null,
      resulting_revision_id: null,
    });
    const replacement = setup.fixture.repos.drafts.createDraft({
      chapter_id: setup.chapter.id,
      prose: "A replacement draft changes the chapter's events.",
      word_count: 7,
      model_name: "mock",
      origin: "hand_edited",
    });
    setup.fixture.repos.chapters.approveDraft(replacement.id);
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "The replacement events." });
    expect(settlement.continueGate(setup.chapter.id)).toMatchObject({ code: "STALE_SETTLEMENT" });

    const dismissed = settlement.dismissStaleProposals(setup.chapter.id);
    expect(dismissed.map((proposal) => proposal.id)).toContain(stale.id);
    expect(setup.fixture.repos.settlements.getProposal(stale.id)?.decision).toBe("rejected");
    expect(settlement.continueGate(setup.chapter.id).code).toBe("CONTINUITY_DIRTY");
    new ContinuationService(setup.fixture.repos, new SettlementMockProvider()).reconcile(setup.project.id);
    expect(settlement.continueGate(setup.chapter.id).allowed).toBe(true);
    expect(setup.fixture.repos.settlements.getProposal(historicalAccepted.id)?.decision).toBe("accepted");
    setup.fixture.close();
  });

  it("does not let a historical rejected proposal block after canon advances", () => {
    const setup = approvedChapter();
    const commit = new AuthoritativeCommitService(setup.fixture.repos);
    const entityRevision = commit.commitCanonPayload(setup.project.id, {
      category: "character",
      name: "Han Chen",
      status: "alive",
    });
    const entity = setup.fixture.repos.canon.getEntity(entityRevision.target_id)!;
    const settlement = new SettlementService(setup.fixture.repos, new SettlementMockProvider());
    const proposal = settlement.addManualProposal(setup.chapter.id, {
      kind: "character_state",
      payload: { entity_id: entity.id, status: "dead" },
      quoted_evidence: setup.draft.prose,
    });
    settlement.decide(proposal.id, "rejected", "The approved chapter does not establish this state.");
    commit.editCanon(entity.id, { status: "sealed" });
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "The chapter events are settled." });
    expect(settlement.continueGate(setup.chapter.id).allowed).toBe(true);
    setup.fixture.close();
  });

  it("preserves the earliest dirty chapter and reconciles only complete affected history", () => {
    const setup = approvedChapter();
    const continuation = new ContinuationService(setup.fixture.repos, new SettlementMockProvider());
    continuation.reopen(setup.chapter.id);
    expect(continuation.reopen(setup.chapter.id).continuity_dirty_from_chapter).toBe(2);
    expect(setup.fixture.repos.projects.getProject(setup.project.id)?.continuity_dirty_from_chapter).toBe(2);
    const reconciled = continuation.reconcile(setup.project.id);
    expect(reconciled.continuity_dirty_from_chapter).toBeNull();
    setup.fixture.close();
  });

  it("does not leave an option committed when its authoritative payload fails", () => {
    const setup = approvedChapter();
    const option = setup.fixture.repos.options.saveOptions(setup.project.id, "character", [{
      title: "Invalid",
      payload: { name: "No category" },
    }])[0]!;
    expect(() => new AuthoritativeCommitService(setup.fixture.repos).commitOption(option.id)).toThrow(WorkflowConflictError);
    expect(setup.fixture.repos.options.getOption(option.id)?.status).toBe("active");
    setup.fixture.close();
  });
});
