import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";

export interface ReaderChapter {
  id: string;
  chapter_number: number;
  title: string;
  prose: string;
}

export class ReaderService {
  constructor(private repos: Repositories) {}

  listApproved(projectId: string): { chapters: ReaderChapter[]; omittedChapterNumbers: number[] } {
    const all = this.repos.chapters.listChapters(projectId);
    const chapters: ReaderChapter[] = [];
    const omittedChapterNumbers: number[] = [];
    for (const chapter of all) {
      if (!chapter.approved_draft_id) {
        omittedChapterNumbers.push(chapter.chapter_number);
        continue;
      }
      const draft = this.repos.chapters.getDraft(chapter.approved_draft_id);
      if (!draft) {
        omittedChapterNumbers.push(chapter.chapter_number);
        continue;
      }
      chapters.push({
        id: chapter.id,
        chapter_number: chapter.chapter_number,
        title: chapter.title,
        prose: draft.prose,
      });
    }
    return { chapters, omittedChapterNumbers };
  }

  getApprovedChapter(chapterId: string): ReaderChapter {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", "Chapter not found");
    if (!chapter.approved_draft_id) {
      throw new WorkflowConflictError("UNAPPROVED_CHAPTER_EXPORT", "Reader only shows approved chapters");
    }
    const draft = this.repos.chapters.getDraft(chapter.approved_draft_id);
    if (!draft) throw new WorkflowConflictError("DRAFT_NOT_FOUND", "Approved draft missing");
    return {
      id: chapter.id,
      chapter_number: chapter.chapter_number,
      title: chapter.title,
      prose: draft.prose,
    };
  }
}
