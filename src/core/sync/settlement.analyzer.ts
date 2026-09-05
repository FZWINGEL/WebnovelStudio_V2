import type { Repositories } from "../../db/repositories/index.js";
import { ProviderError, type ModelMessage, type ModelProvider } from "../providers/types.js";
import type { PlanningCompletionOptions } from "../providers/planning-generation.js";
import { createTrackedProvider, type TrackedGenerationResult } from "../providers/tracked-generation.js";
import {
  SettlementAnalysisResponseSchema,
  type SettlementAnalysisResponse,
  type SettlementProposal,
} from "../models/settlement.types.js";
import { WorkflowConflictError } from "../../db/errors.js";

export class SettlementAnalyzer {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider,
  ) {}

  async analyze(chapterId: string, draftId: string, options?: PlanningCompletionOptions): Promise<{ status: "completed" | "unavailable" | "failed"; proposals: SettlementProposal[]; error?: string }> {
    const source = this.assertApprovedSource(chapterId, draftId);
    const request = this.buildMessages(source.chapterId, source.projectId, source.draftId, source.prose);
    const { runId, ...completion } = options || {};
    const settlementRun = this.repos.settlements.createRun(chapterId, draftId, "running");

    let tracked: TrackedGenerationResult<SettlementAnalysisResponse>;
    try {
      const trackedProvider = createTrackedProvider({
        repos: this.repos,
        provider: this.provider,
        projectId: source.projectId,
        stage: "settlement",
        referenceId: chapterId,
        runId,
        receipt: request.receipt,
      });
      tracked = await trackedProvider.generateStructured(
        request.messages,
        SettlementAnalysisResponseSchema,
        { ...completion, temperature: completion.temperature ?? 0.2, max_tokens: completion.max_tokens ?? 4096, response_format: { type: "json_object" } },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.repos.settlements.updateRun(settlementRun.id, "failed", message);
      return { status: "failed", proposals: [], error: message };
    }

    const providerError = tracked.error instanceof ProviderError ? tracked.error : null;
    const providerStatus = providerError?.failure.kind === "network" ? "unavailable" : "failed";
    // A provider result that arrives after Stop/cancellation is not a valid
    // settlement. The tracked run status is authoritative even when an
    // adapter resolves a late value after its abort signal was raised.
    if (tracked.run.status !== "completed" || !tracked.result) {
      const message = tracked.error?.message || `Tracked settlement generation ${tracked.run.status}`;
      this.repos.settlements.updateRun(settlementRun.id, providerStatus, message);
      return { status: providerStatus, proposals: [], error: message };
    }

    try {
      const proposals = this.persistValidatedResult(source, tracked.result);
      this.repos.settlements.updateRun(settlementRun.id, "completed");
      return { status: "completed", proposals };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.repos.settlements.updateRun(settlementRun.id, "failed", message);
      return { status: "failed", proposals: [], error: message };
    }
  }

  markUnavailable(chapterId: string, draftId: string | null, error: string): void {
    this.repos.settlements.createRun(chapterId, draftId, "unavailable", error);
  }

  private assertApprovedSource(chapterId: string, draftId: string) {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
    const draft = this.repos.chapters.getDraft(draftId);
    if (!draft || draft.chapter_id !== chapterId) {
      throw new WorkflowConflictError("DRAFT_NOT_FOUND", `Draft ${draftId} not found for chapter ${chapterId}`);
    }
    if (chapter.approved_draft_id !== draftId || !draft.is_approved || draft.is_partial) {
      throw new WorkflowConflictError("APPROVED_DRAFT_REQUIRED", "Settlement requires the chapter's approved, complete draft");
    }
    return { chapterId, projectId: chapter.project_id, draftId, prose: draft.prose, chapter };
  }

  private buildMessages(chapterId: string, projectId: string, draftId: string, prose: string): {
    messages: ModelMessage[];
    receipt: {
      chapterId: string;
      planRevisionId: string | null;
      sources: unknown[];
    };
  } {
    const chapter = this.repos.chapters.getChapter(chapterId)!;
    const plan = chapter.active_plan_revision_id
      ? this.repos.revisions.getRevision(chapter.active_plan_revision_id)
      : null;
    const entities = chapter.active_canon_ids.length > 0
      ? this.repos.canon.getEntitiesByIds(chapter.active_canon_ids)
      : [];
    const threads = chapter.active_plot_thread_ids.length > 0
      ? this.repos.plot.getThreadsByIds(chapter.active_plot_thread_ids)
      : [];

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are the continuity settlement analyzer. Extract only changes evidenced by the approved chapter prose. Return JSON matching the supplied schema. Every proposal must quote an exact non-empty substring of the prose. The summary is the post-write actual summary and is always continuity-critical. Do not invent facts or mutate canon.",
      },
      {
        role: "user",
        content: JSON.stringify({
          chapter_id: chapterId,
          project_id: projectId,
          source_draft_id: draftId,
          planned_chapter: plan?.payload ?? {
            title: chapter.title,
            summary: chapter.summary,
            hook: chapter.cliffhanger_hook,
          },
          relevant_canon: entities,
          relevant_threads: threads,
          approved_prose: prose,
          proposal_kinds: ["character_state", "power", "inventory", "new_entity", "timeline", "thread_status", "term", "hook"],
          criticality_rule: "death, status, location, power, possession, time, identity, thread resolution, and summary are continuity_critical; optional lore is deferrable",
        }),
      },
    ];
    return {
      messages,
      receipt: {
        chapterId,
        planRevisionId: chapter.active_plan_revision_id ?? null,
        sources: [
          { kind: "approved_draft", id: draftId },
          ...(plan ? [{ kind: "chapter_plan", id: plan.id }] : []),
          ...entities.map((entity) => ({ kind: "canon_entity", id: entity.id, revision_id: entity.active_revision_id ?? null })),
          ...threads.map((thread) => ({ kind: "plot_thread", id: thread.id, revision_id: thread.active_revision_id ?? null })),
        ],
      },
    };
  }

  private persistValidatedResult(
    source: ReturnType<SettlementAnalyzer["assertApprovedSource"]>,
    response: SettlementAnalysisResponse,
  ): SettlementProposal[] {
    const currentSource = this.assertApprovedSource(source.chapterId, source.draftId);
    const chapter = currentSource.chapter;
    if (response.source_draft_id && response.source_draft_id !== source.draftId) {
      throw new WorkflowConflictError("STALE_SETTLEMENT", "Analyzer response belongs to a different draft");
    }
    if (response.summary.source_draft_id && response.summary.source_draft_id !== source.draftId) {
      throw new WorkflowConflictError("STALE_SETTLEMENT", "Analyzer summary belongs to a different draft");
    }
    const summaryQuote = this.assertEvidence(response.summary.quoted_evidence, source.prose);
    const normalized: Array<Omit<SettlementProposal, "id" | "created_at" | "decided_at"> & { id?: string }> = [{
      project_id: chapter.project_id,
      chapter_id: chapter.id,
      source_draft_id: source.draftId,
      origin: "analyzer",
      kind: "summary",
      criticality: "continuity_critical",
      payload: {
        actual_summary: response.summary.actual_summary,
        actual_hook: response.summary.actual_hook ?? null,
        source_draft_id: source.draftId,
        source: "analyzer",
      },
      quoted_evidence: summaryQuote,
      confidence: 1,
      decision: "pending",
      decision_note: null,
      prior_revision_id: chapter.accepted_summary_revision_id ?? null,
      resulting_revision_id: null,
    }];

    for (const candidate of response.proposals) {
      if (candidate.kind === "summary") {
        throw new WorkflowConflictError("INVALID_SETTLEMENT_PROPOSAL", "Analyzer summary must be returned in the summary field");
      }
      if (candidate.source_draft_id && candidate.source_draft_id !== source.draftId) {
        throw new WorkflowConflictError("STALE_SETTLEMENT", "Analyzer proposal belongs to a different draft");
      }
      if (candidate.payload.source_draft_id && candidate.payload.source_draft_id !== source.draftId) {
        throw new WorkflowConflictError("STALE_SETTLEMENT", "Analyzer proposal payload belongs to a different draft");
      }
      const quotedEvidence = this.assertEvidence(candidate.quoted_evidence, source.prose);
      const priorRevisionId = this.validateCandidateTarget(chapter.project_id, candidate.kind, candidate.payload, candidate.prior_revision_id ?? null);
      normalized.push({
        project_id: chapter.project_id,
        chapter_id: chapter.id,
        source_draft_id: source.draftId,
        origin: "analyzer",
        kind: candidate.kind,
        criticality: this.normalizeCriticality(candidate.kind, candidate.criticality),
        payload: candidate.payload,
        quoted_evidence: quotedEvidence,
        confidence: candidate.confidence ?? null,
        decision: "pending",
        decision_note: null,
        prior_revision_id: priorRevisionId,
        resulting_revision_id: null,
      });
    }

    return this.repos.revisions.withTransaction(() => normalized.map((proposal) => this.repos.settlements.addProposal(proposal)));
  }

  private assertEvidence(evidence: string, prose: string): string {
    const quote = evidence.trim();
    if (!quote || !prose.includes(quote)) {
      throw new WorkflowConflictError("INVALID_SETTLEMENT_EVIDENCE", "Analyzer evidence must be an exact quote from the approved draft");
    }
    return quote;
  }

  private validateCandidateTarget(projectId: string, kind: SettlementProposal["kind"], payload: Record<string, unknown>, priorRevisionId: string | null): string | null {
    if (kind === "thread_status") {
      const threadId = String(payload.thread_id || "");
      const thread = threadId ? this.repos.plot.getThread(threadId) : null;
      if (!thread || thread.project_id !== projectId) throw new WorkflowConflictError("INVALID_SETTLEMENT_TARGET", "Thread proposal targets an unknown thread");
      const currentRevisionId = thread.active_revision_id ?? null;
      if (priorRevisionId && priorRevisionId !== currentRevisionId) throw new WorkflowConflictError("STALE_SETTLEMENT", "Thread proposal prior revision is stale");
      return currentRevisionId;
    }
    if (["character_state", "power", "inventory"].includes(kind)) {
      const entityId = String(payload.entity_id || "");
      const entity = entityId ? this.repos.canon.getEntity(entityId) : null;
      if (!entity || entity.project_id !== projectId) throw new WorkflowConflictError("INVALID_SETTLEMENT_TARGET", "Canon proposal targets an unknown entity");
      const currentRevisionId = entity.active_revision_id ?? null;
      if (priorRevisionId && priorRevisionId !== currentRevisionId) throw new WorkflowConflictError("STALE_SETTLEMENT", "Canon proposal prior revision is stale");
      return currentRevisionId;
    }
    return priorRevisionId;
  }

  private normalizeCriticality(kind: SettlementProposal["kind"], requested: SettlementProposal["criticality"]): SettlementProposal["criticality"] {
    if (["summary", "character_state", "power", "inventory", "timeline", "thread_status", "hook"].includes(kind)) {
      return "continuity_critical";
    }
    return requested;
  }
}
