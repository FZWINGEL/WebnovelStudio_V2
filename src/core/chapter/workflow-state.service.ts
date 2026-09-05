import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { WorkflowReason, WorkflowState } from "../models/workflow.types.js";
import { ApprovalService } from "../audit/approval.service.js";

export function primaryDeskAction(state: WorkflowState): { action: string; label: string } {
  if (state.generation === "running") return { action: "stop", label: "Stop" };
  if (state.draft === "approved" && state.settlement === "complete") return { action: "continue", label: "Continue" };
  if (state.draft === "approved") return { action: "settle", label: "Settle" };
  if (state.plan !== "committed" && state.plan !== "stale") return { action: "commit-plan", label: "Commit plan" };
  if (state.draft === "none") return { action: "write", label: "Generate draft" };
  if (state.audit === "required" || state.audit === "stale" || state.audit === "blocked") {
    return { action: "l1", label: "Run L1" };
  }
  return { action: "approve", label: "Approve" };
}

export function primaryWorkflowPill(state: WorkflowState): string {
  if (state.generation === "running") return "Generating";
  if (state.audit === "blocked") return "Audit blocked";
  if (state.settlement === "pending") return "Settlement pending";
  if (state.continuity === "at_risk") return "Continuity at risk";
  if (state.generation === "partial") return "Partial draft";
  if (state.generation === "failed") return "Generation failed";
  if (state.generation === "cancelled") return "Cancelled";
  if (state.draft === "approved" && state.settlement === "complete") return "Settled";
  if (state.draft === "approved") return "Approved";
  if (state.plan === "committed") return "Plan committed";
  if (state.plan === "candidate") return "Plan candidate";
  return "Idle";
}

export class WorkflowStateService {
  constructor(private repos: Repositories) {}

  getState(chapterId: string): WorkflowState {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) {
      throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
    }

    const reasons: WorkflowReason[] = [];
    const latestRun = this.repos.runs.latestForReference(chapterId);
    const drafts = this.repos.drafts.listDraftsForChapter(chapterId);
    const latestDraft = drafts[0] ?? null;
    const l1 = latestDraft ? this.repos.audits.latestL1(latestDraft.id) : null;
    const proposals = this.repos.settlements.listForChapter(chapterId);
    const project = this.repos.projects.getProject(chapter.project_id) as {
      continuity_dirty_from_chapter?: number | null;
    } | null;

    const generation = this.generationFacet(latestRun?.status, latestDraft?.is_partial);
    const plan = this.planFacet(chapter);
    const draft = chapter.approved_draft_id ? "approved" : latestDraft ? "candidate" : "none";
    const audit = this.auditFacet(chapter, latestDraft, l1, reasons);
    const pending = proposals.filter((p) => p.decision === "pending" || p.decision === "deferred");
    const settlement = !chapter.approved_draft_id
      ? "not_started"
      : chapter.accepted_summary_revision_id && pending.length === 0
        ? "complete"
        : pending.length || proposals.length
          ? "pending"
          : "not_started";
    const dirtyFrom = project?.continuity_dirty_from_chapter ?? null;
    const continuity = dirtyFrom != null && chapter.chapter_number >= dirtyFrom ? "at_risk" : "clean";

    if (plan === "missing") {
      reasons.push({ code: "PLAN_MISSING", message: "No working or committed plan", blocking: true });
    }
    if (plan === "stale") {
      reasons.push({ code: "PLAN_STALE", message: "Working plan changed after the committed revision", blocking: false });
    }
    if (continuity === "at_risk") {
      reasons.push({
        code: "CONTINUITY_DIRTY",
        message: `Continuity at risk from chapter ${dirtyFrom}`,
        blocking: true,
      });
    }
    if (generation === "running") {
      reasons.push({ code: "GENERATION_RUNNING", message: "A generation run is in progress", blocking: true });
    }

    return {
      generation,
      plan,
      draft,
      audit,
      settlement,
      continuity,
      debtCount: pending.length,
      reasons,
    };
  }

  private generationFacet(
    status: string | undefined,
    isPartial?: boolean,
  ): WorkflowState["generation"] {
    if (status === "running" || status === "queued") return "running";
    if (status === "failed") return "failed";
    if (status === "cancelled") return "cancelled";
    if (status === "interrupted" || isPartial) return "partial";
    return "idle";
  }

  private planFacet(chapter: {
    active_plan_revision_id?: string | null;
    working_plan_json?: unknown;
    working_plan_updated_at?: string | null;
  }): WorkflowState["plan"] {
    if (chapter.active_plan_revision_id) {
      const revision = this.repos.revisions.getRevision(chapter.active_plan_revision_id);
      if (
        chapter.working_plan_updated_at &&
        revision?.created_at &&
        chapter.working_plan_updated_at > revision.created_at
      ) {
        return "stale";
      }
      return "committed";
    }
    if (chapter.working_plan_json) return "candidate";
    return "missing";
  }

  private auditFacet(
    chapter: { id: string; active_plan_revision_id?: string | null },
    latestDraft: { id: string; prose: string; is_partial?: boolean } | null,
    l1: { status: string; input_hash: string | null; prose_hash: string | null } | null,
    reasons: WorkflowReason[],
  ): WorkflowState["audit"] {
    if (!latestDraft || latestDraft.is_partial) {
      reasons.push({ code: "AUDIT_REQUIRED", message: "A complete draft revision needs L1", blocking: true });
      return "required";
    }
    if (!l1) {
      reasons.push({ code: "AUDIT_REQUIRED", message: "L1 has not been run on the latest draft", blocking: true });
      return "required";
    }
    if (l1.status === "unavailable") return "unavailable";
    const fp = new ApprovalService(this.repos).currentFingerprint(chapter.id, latestDraft.prose);
    if (l1.input_hash !== fp.inputHash || l1.prose_hash !== fp.proseHash) {
      reasons.push({ code: "AUDIT_STALE", message: "L1 is stale relative to current inputs", blocking: true });
      return "stale";
    }
    if (l1.status === "issues_found") {
      reasons.push({ code: "AUDIT_BLOCKED", message: "L1 found blocking or unwaived issues", blocking: true });
      return "blocked";
    }
    return "passed";
  }
}
