import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../providers/types.js";
import type { PlanningCompletionOptions } from "../providers/planning-generation.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";
import { SettlementAnalyzer } from "./settlement.analyzer.js";
import { WorkflowConflictError } from "../../db/errors.js";
import {
  SettlementKindSchema,
  SettlementSummaryPayloadSchema,
  type SettlementProposal,
} from "../models/settlement.types.js";

export class SettlementService {
  private analyzer: SettlementAnalyzer;
  private commit: AuthoritativeCommitService;

  constructor(private repos: Repositories, provider: ModelProvider) {
    this.analyzer = new SettlementAnalyzer(repos, provider);
    this.commit = new AuthoritativeCommitService(repos);
  }

  async analyze(chapterId: string, draftId: string, mode: "live" | "unavailable" = "live", completion?: PlanningCompletionOptions) {
    this.assertApprovedSource(chapterId, draftId);
    if (mode === "unavailable") {
      this.analyzer.markUnavailable(chapterId, draftId, "analyzer unavailable");
      return { status: "unavailable" as const, proposals: [] };
    }
    return this.analyzer.analyze(chapterId, draftId, completion);
  }

  addManualProposal(chapterId: string, payload: {
    kind: SettlementProposal["kind"];
    payload: Record<string, unknown>;
    quoted_evidence?: string;
    criticality?: SettlementProposal["criticality"];
  }): SettlementProposal {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", "Chapter not found");
    let kind: SettlementProposal["kind"];
    try {
      kind = SettlementKindSchema.parse(payload.kind);
    } catch {
      throw new WorkflowConflictError("INVALID_PROPOSAL", `Unsupported settlement proposal kind: ${String(payload.kind)}`);
    }
    if (!payload.payload || typeof payload.payload !== "object" || Object.keys(payload.payload).length === 0) {
      throw new WorkflowConflictError("INVALID_PROPOSAL", "Manual proposal payload is required");
    }
    const criticality = this.normalizeCriticality(kind, payload.criticality || this.defaultCriticality(kind));
    if (kind === "summary") throw new WorkflowConflictError("SUMMARY_REQUIRES_SOURCE", "Use manual actual-summary for chapter summaries");
    this.validateManualTarget(chapter.project_id, kind, payload.payload);
    return this.repos.revisions.withTransaction(() => this.repos.settlements.addProposal({
      project_id: chapter.project_id,
      chapter_id: chapterId,
      source_draft_id: null,
      origin: "author",
      kind,
      criticality,
      payload: payload.payload,
      quoted_evidence: payload.quoted_evidence?.trim() || null,
      confidence: 1,
      decision: "pending",
      decision_note: null,
      prior_revision_id: this.currentPriorRevision(chapter.project_id, kind, payload.payload),
      resulting_revision_id: null,
    }));
  }

  decide(
    proposalId: string,
    decision: SettlementProposal["decision"],
    note?: string,
    payload?: Record<string, unknown>,
  ): SettlementProposal {
    return this.repos.revisions.withTransaction(() => {
      const proposal = this.repos.settlements.getProposal(proposalId);
      if (!proposal) throw new WorkflowConflictError("PROPOSAL_NOT_FOUND", "Proposal not found");
      const chapter = this.repos.chapters.getChapter(proposal.chapter_id);
      if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", "Chapter not found");
      const current = payload && typeof payload === "object"
        ? this.repos.settlements.updatePayload(proposalId, payload)
        : proposal;
      this.assertProposalCurrent(current);

      if (decision === "accepted") {
        if (current.kind === "summary") {
          const revision = this.commit.commitSummary(current.chapter_id, {
            ...current.payload,
            source_draft_id: current.source_draft_id,
            source: current.origin === "author" ? "manual" : "analyzer",
          }, current.id);
          return this.repos.settlements.decide(proposalId, "accepted", note, revision.id);
        }
        const revisionId = this.applyProposal(current);
        return this.repos.settlements.decide(proposalId, "accepted", note, revisionId);
      }

      if (decision === "rejected" && current.criticality === "continuity_critical" && current.kind !== "summary" && current.kind !== "new_entity" && !current.prior_revision_id) {
        throw new WorkflowConflictError("REJECTION_NEEDS_PRIOR_STATE", "Rejecting this critical proposal requires a prior authoritative state");
      }
      if (decision === "rejected" && current.criticality === "continuity_critical" && current.kind !== "summary" && current.kind !== "new_entity") {
        this.assertPriorRevisionCurrent(current);
      }
      return this.repos.settlements.decide(proposalId, decision, note);
    });
  }

  commitManualSummary(chapterId: string, payload: Record<string, unknown>) {
    const source = this.assertApprovedSource(chapterId);
    if (payload.source_draft_id && String(payload.source_draft_id) !== source.id) {
      throw new WorkflowConflictError("STALE_SETTLEMENT", "Manual summary belongs to a different approved draft");
    }
    const normalized = SettlementSummaryPayloadSchema.safeParse({
      ...payload,
      source_draft_id: source.id,
      source: "manual",
      actual_hook: payload.actual_hook == null ? null : payload.actual_hook,
    });
    if (!normalized.success) {
      throw new WorkflowConflictError("INVALID_SUMMARY", normalized.error.message);
    }
    return this.commit.commitSummary(chapterId, normalized.data);
  }

  /**
   * Explicitly dismiss analyzer proposals produced for an older approved
   * draft. A replacement draft makes those proposals unsafe to accept, but
   * they remain readable until the author acknowledges that they are stale.
   * This action only records a rejection; it never mutates authority.
   */
  dismissStaleProposals(chapterId: string, note = "Superseded by the current approved draft."): SettlementProposal[] {
    const source = this.assertApprovedSource(chapterId);
    return this.repos.revisions.withTransaction(() => {
      const stale = this.repos.settlements.listForChapter(chapterId).filter(
        (proposal) => proposal.origin === "analyzer"
          && proposal.source_draft_id !== source.id
          && (proposal.decision === "pending" || proposal.decision === "deferred"),
      );
      return stale.map((proposal) => this.repos.settlements.decide(
        proposal.id,
        "rejected",
        `${note.trim() || "Superseded by the current approved draft."} Source draft ${proposal.source_draft_id || "unknown"} is no longer approved.`,
      ));
    });
  }

  continueGate(chapterId: string): { allowed: boolean; code?: string; message?: string } {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) return { allowed: false, code: "CHAPTER_NOT_FOUND", message: "Chapter not found" };
    const approved = this.repos.chapters.getDraft(chapter.approved_draft_id || "");
    if (!approved || !approved.is_approved || approved.is_partial) {
      return { allowed: false, code: "APPROVED_DRAFT_REQUIRED", message: "An approved complete draft is required" };
    }
    const summary = chapter.accepted_summary_revision_id
      ? this.repos.revisions.getRevision(chapter.accepted_summary_revision_id)
      : null;
    if (!summary || summary.target_type !== "chapter_summary" || summary.target_id !== chapterId) {
      return { allowed: false, code: "MISSING_ACTUAL_SUMMARY", message: "Accepted actual summary is required" };
    }
    const parsedSummary = SettlementSummaryPayloadSchema.safeParse(summary.payload);
    if (!parsedSummary.success || parsedSummary.data.source_draft_id !== approved.id) {
      return { allowed: false, code: "STALE_SETTLEMENT", message: "Accepted summary belongs to a different draft" };
    }

    const proposals = this.repos.settlements.listForChapter(chapterId);
    const stale = proposals.find((proposal) => proposal.origin === "analyzer" && proposal.source_draft_id !== approved.id && (proposal.decision === "pending" || proposal.decision === "deferred"));
    if (stale) return { allowed: false, code: "STALE_SETTLEMENT", message: "Settlement proposals must be rerun for the approved draft" };
    const pendingCritical = proposals.filter(
      (p) => p.criticality === "continuity_critical" && (p.decision === "pending" || p.decision === "deferred"),
    );
    if (pendingCritical.length > 0) {
      return { allowed: false, code: "CRITICAL_PENDING", message: "Critical proposals are still pending" };
    }
    // Accepted analyzer history from a superseded draft remains inspectable,
    // but it is no longer part of the current settlement. Only validate the
    // resulting revision for current analyzer rows (and all author rows).
    const invalidAccepted = proposals.find((p) => p.decision === "accepted"
      && (p.origin !== "analyzer" || p.source_draft_id === approved.id)
      && this.requiresRevision(p)
      && !p.resulting_revision_id);
    if (invalidAccepted) return { allowed: false, code: "INVALID_SETTLEMENT", message: "Accepted settlement proposal has no resulting revision" };
    const project = this.repos.projects.getProject(chapter.project_id);
    const targetChapter = chapter.chapter_number + 1;
    if (project?.continuity_dirty_from_chapter && targetChapter >= project.continuity_dirty_from_chapter) {
      return { allowed: false, code: "CONTINUITY_DIRTY", message: "Continuity is at risk until reconciled" };
    }
    return { allowed: true };
  }

  private applyProposal(proposal: SettlementProposal): string | null {
    const payload = proposal.payload;
    switch (proposal.kind) {
      case "thread_status": {
        const threadId = String(payload.thread_id || "");
        if (!threadId) throw new WorkflowConflictError("INVALID_PROPOSAL", "Thread proposal requires thread_id");
        return this.commit.editThread(threadId, { status: payload.status as string }).revision.id;
      }
      case "character_state":
      case "power":
      case "inventory": {
        const entityId = String(payload.entity_id || "");
        if (!entityId) throw new WorkflowConflictError("INVALID_PROPOSAL", "Canon proposal requires entity_id");
        const updates = { ...payload };
        delete updates.entity_id;
        return this.commit.editCanon(entityId, updates).revision.id;
      }
      case "new_entity": {
        if (payload.category && payload.name) return this.commit.commitCanonPayload(proposal.project_id, payload).id;
        if (payload.title && payload.description) return this.commit.createThread(proposal.project_id, payload).revision.id;
        throw new WorkflowConflictError("INVALID_PROPOSAL", "New entity proposal requires category/name or title/description");
      }
      case "term": {
        return this.commit.commitTermPayload(proposal.project_id, payload).id;
      }
      case "summary":
        throw new WorkflowConflictError("INVALID_PROPOSAL", "Summary proposals use the summary commit path");
      default:
        return null;
    }
  }

  private assertProposalCurrent(proposal: SettlementProposal): void {
    const chapter = this.repos.chapters.getChapter(proposal.chapter_id);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", "Chapter not found");
    const approved = chapter.approved_draft_id ? this.repos.chapters.getDraft(chapter.approved_draft_id) : null;
    if (!approved || !approved.is_approved || approved.is_partial) throw new WorkflowConflictError("APPROVED_DRAFT_REQUIRED", "An approved complete draft is required");
    if (proposal.origin === "analyzer" && proposal.source_draft_id !== approved.id) {
      throw new WorkflowConflictError("STALE_SETTLEMENT", "Settlement proposal belongs to a different approved draft");
    }
    if (proposal.payload.source_draft_id && String(proposal.payload.source_draft_id) !== approved.id) {
      throw new WorkflowConflictError("STALE_SETTLEMENT", "Settlement proposal payload belongs to a different approved draft");
    }
    if (proposal.kind === "summary") {
      const parsed = SettlementSummaryPayloadSchema.safeParse({ ...proposal.payload, source_draft_id: proposal.source_draft_id });
      if (!parsed.success || parsed.data.source_draft_id !== approved.id) throw new WorkflowConflictError("STALE_SETTLEMENT", "Summary proposal is stale");
    }
  }

  private assertPriorRevisionCurrent(proposal: SettlementProposal): void {
    if (!this.hasCurrentPriorRevision(proposal)) {
      throw new WorkflowConflictError("STALE_SETTLEMENT", "The named prior authoritative state has changed");
    }
  }

  private hasCurrentPriorRevision(proposal: SettlementProposal): boolean {
    if (!proposal.prior_revision_id) return false;
    if (proposal.kind === "thread_status" && proposal.payload.thread_id) {
      const thread = this.repos.plot.getThread(String(proposal.payload.thread_id));
      return Boolean(thread && thread.active_revision_id === proposal.prior_revision_id);
    }
    if (["character_state", "power", "inventory"].includes(proposal.kind) && proposal.payload.entity_id) {
      const entity = this.repos.canon.getEntity(String(proposal.payload.entity_id));
      return Boolean(entity && entity.active_revision_id === proposal.prior_revision_id);
    }
    return Boolean(this.repos.revisions.getRevision(proposal.prior_revision_id));
  }

  private assertApprovedSource(chapterId: string, draftId?: string): { id: string; projectId: string } {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", "Chapter not found");
    const sourceId = draftId || chapter.approved_draft_id;
    const draft = sourceId ? this.repos.chapters.getDraft(sourceId) : null;
    if (!draft || draft.chapter_id !== chapterId || chapter.approved_draft_id !== draft.id || !draft.is_approved || draft.is_partial) {
      throw new WorkflowConflictError("APPROVED_DRAFT_REQUIRED", "Settlement requires the chapter's approved, complete draft");
    }
    return { id: draft.id, projectId: chapter.project_id };
  }

  private defaultCriticality(kind: SettlementProposal["kind"]): SettlementProposal["criticality"] {
    return ["character_state", "power", "inventory", "timeline", "thread_status", "summary", "hook"].includes(kind)
      ? "continuity_critical"
      : "deferrable";
  }

  private normalizeCriticality(kind: SettlementProposal["kind"], requested: SettlementProposal["criticality"]): SettlementProposal["criticality"] {
    if (["summary", "character_state", "power", "inventory", "timeline", "thread_status", "hook"].includes(kind)) {
      return "continuity_critical";
    }
    return requested;
  }

  private currentPriorRevision(projectId: string, kind: SettlementProposal["kind"], payload: Record<string, unknown>): string | null {
    if (kind === "thread_status" && payload.thread_id) return this.repos.plot.getThread(String(payload.thread_id))?.active_revision_id ?? null;
    if (["character_state", "power", "inventory"].includes(kind) && payload.entity_id) return this.repos.canon.getEntity(String(payload.entity_id))?.active_revision_id ?? null;
    return null;
  }

  private validateManualTarget(projectId: string, kind: SettlementProposal["kind"], payload: Record<string, unknown>): void {
    if (kind === "thread_status") {
      const thread = payload.thread_id ? this.repos.plot.getThread(String(payload.thread_id)) : null;
      if (!thread || thread.project_id !== projectId) throw new WorkflowConflictError("INVALID_PROPOSAL", "Thread proposal targets an unknown thread");
      if (!payload.status || !["open", "progressing", "resolved", "dropped"].includes(String(payload.status))) {
        throw new WorkflowConflictError("INVALID_PROPOSAL", "Thread proposal requires a valid status");
      }
    }
    if (["character_state", "power", "inventory"].includes(kind)) {
      const entity = payload.entity_id ? this.repos.canon.getEntity(String(payload.entity_id)) : null;
      if (!entity || entity.project_id !== projectId) throw new WorkflowConflictError("INVALID_PROPOSAL", "Canon proposal targets an unknown entity");
    }
    if (kind === "term" && (!payload.concept_id || !payload.english_translation)) {
      throw new WorkflowConflictError("INVALID_PROPOSAL", "Term proposal requires concept_id and english_translation");
    }
  }

  private requiresRevision(proposal: SettlementProposal): boolean {
    return ["summary", "thread_status", "character_state", "power", "inventory", "new_entity"].includes(proposal.kind);
  }
}
