import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import { SettlementService } from "../sync/settlement.service.js";
import { SettlementSummaryPayloadSchema } from "../models/settlement.types.js";
import type { ModelProvider } from "../providers/types.js";

export class ContinuationService {
  private settlement: SettlementService;

  constructor(private repos: Repositories, provider: ModelProvider) {
    this.settlement = new SettlementService(repos, provider);
  }

  continueFrom(chapterId: string) {
    return this.repos.revisions.withTransaction(() => {
      const gate = this.settlement.continueGate(chapterId);
      if (!gate.allowed) {
        throw new WorkflowConflictError(gate.code || "CONTINUE_BLOCKED", gate.message || "Continue is blocked");
      }
      const chapter = this.repos.chapters.getChapter(chapterId)!;
      return this.repos.chapters.createWorkspace({
        project_id: chapter.project_id,
        chapter_number: chapter.chapter_number + 1,
        arc_id: chapter.arc_id,
      });
    });
  }

  reopen(chapterId: string) {
    return this.repos.revisions.withTransaction(() => {
      const chapter = this.repos.chapters.getChapter(chapterId);
      if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", "Chapter not found");
      const dirtyFrom = chapter.chapter_number + 1;
      const project = this.repos.projects.getProject(chapter.project_id);
      const earliest = project?.continuity_dirty_from_chapter == null
        ? dirtyFrom
        : Math.min(project.continuity_dirty_from_chapter, dirtyFrom);
      this.repos.projects.setContinuityDirtyFrom(chapter.project_id, earliest);
      return { chapter, continuity_dirty_from_chapter: earliest };
    });
  }

  /**
   * Clear the project's continuity dirty marker only after every existing
   * affected chapter has an approved complete draft, a summary sourced from
   * that draft, and no pending critical settlement proposal.
   */
  reconcile(projectId: string): { project_id: string; continuity_dirty_from_chapter: null; reconciled_chapters: string[] } {
    return this.repos.revisions.withTransaction(() => {
      const project = this.repos.projects.getProject(projectId);
      if (!project) throw new WorkflowConflictError("PROJECT_NOT_FOUND", "Project not found");
      const dirtyFrom = project.continuity_dirty_from_chapter;
      if (dirtyFrom == null) return { project_id: projectId, continuity_dirty_from_chapter: null, reconciled_chapters: [] };

      const chapters = this.repos.chapters.listChapters(projectId).filter((chapter) => chapter.chapter_number >= dirtyFrom);
      const reconciled: string[] = [];
      for (const chapter of chapters) {
        const approved = chapter.approved_draft_id ? this.repos.chapters.getDraft(chapter.approved_draft_id) : null;
        const summary = chapter.accepted_summary_revision_id
          ? this.repos.revisions.getRevision(chapter.accepted_summary_revision_id)
          : null;
        const parsedSummary = summary ? SettlementSummaryPayloadSchema.safeParse(summary.payload) : null;
        const summarySource = parsedSummary?.success ? parsedSummary.data.source_draft_id : null;
        const pendingCritical = this.repos.settlements.listForChapter(chapter.id).some(
          (proposal) => proposal.criticality === "continuity_critical" && (proposal.decision === "pending" || proposal.decision === "deferred"),
        );
        const staleProposal = this.repos.settlements.listForChapter(chapter.id).some(
          (proposal) => proposal.origin === "analyzer" && proposal.source_draft_id !== approved?.id && (proposal.decision === "pending" || proposal.decision === "deferred"),
        );
        if (!approved || !approved.is_approved || approved.is_partial || !summary || summary.target_type !== "chapter_summary" || summary.target_id !== chapter.id || !parsedSummary?.success || summarySource !== approved.id || pendingCritical || staleProposal) {
          throw new WorkflowConflictError("CONTINUITY_NOT_RECONCILED", `Chapter ${chapter.chapter_number} still needs an approved draft, matching summary, and settled critical proposals`);
        }
        reconciled.push(chapter.id);
      }

      this.repos.projects.setContinuityDirtyFrom(projectId, null);
      return { project_id: projectId, continuity_dirty_from_chapter: null, reconciled_chapters: reconciled };
    });
  }
}
