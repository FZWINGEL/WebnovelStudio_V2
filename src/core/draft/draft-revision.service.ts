import { v4 as uuidv4 } from "uuid";
import type { Repositories } from "../../db/repositories/index.js";
import { hashContent } from "../../db/repositories/draft.repo.js";
import type { ChapterDraft } from "../models/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { DraftOrigin } from "../../db/repositories/draft.repo.js";

export class DraftRevisionService {
  constructor(private repos: Repositories) {}

  saveWorkingProse(chapterId: string, prose: string): void {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
    this.repos.drafts.saveWorkingProse(chapterId, prose, chapter.approved_draft_id ?? null);
  }

  saveRevision(chapterId: string, options?: {
    prose?: string;
    parentDraftId?: string | null;
    origin?: DraftOrigin;
    runId?: string | null;
    isPartial?: boolean;
    modelName?: string;
  }): ChapterDraft {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
    const working = this.repos.drafts.getWorkingProse(chapterId);
    const prose = options?.prose ?? working.prose;
    if (!prose) throw new WorkflowConflictError("EMPTY_PROSE", "No working prose to save");

    const parentId = options?.parentDraftId ?? working.based_on_draft_id ?? this.latestDraftId(chapterId);
    if (parentId) this.repos.drafts.clearDraftAudit(parentId);

    const wordCount = prose.trim().split(/\s+/).filter(Boolean).length;
    const draft = this.repos.drafts.createDraft({
      id: uuidv4(),
      chapter_id: chapterId,
      prose,
      word_count: wordCount,
      model_name: options?.modelName || "manual",
      parent_draft_id: parentId,
      origin: options?.origin || "hand_edited",
      run_id: options?.runId ?? null,
      is_partial: options?.isPartial ?? false,
      is_approved: false,
    });
    this.repos.drafts.saveWorkingProse(chapterId, prose, draft.id);
    return draft;
  }

  assertApprovable(draftId: string): ChapterDraft {
    const draft = this.repos.drafts.getDraft(draftId) ?? this.repos.chapters.getDraft(draftId);
    if (!draft) throw new WorkflowConflictError("DRAFT_NOT_FOUND", `Draft ${draftId} not found`);
    if (draft.is_partial) {
      throw new WorkflowConflictError("PARTIAL_DRAFT", "Partial, failed, or cancelled drafts cannot be approved");
    }
    const run = draft.run_id ? this.repos.runs.getRun(draft.run_id) : null;
    if (run && (run.status === "cancelled" || run.status === "failed" || run.status === "interrupted")) {
      throw new WorkflowConflictError("UNAPPROVABLE_RUN", `Draft from ${run.status} run cannot be approved`);
    }
    return draft;
  }

  contentHash(prose: string): string {
    return hashContent(prose);
  }

  private latestDraftId(chapterId: string): string | null {
    return this.repos.drafts.listDraftsForChapter(chapterId)[0]?.id ?? null;
  }
}
