import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";

export interface ProjectExportResult {
  content: string;
  omittedChapterNumbers: number[];
  partial: boolean;
}

export class MarkdownExporter {
  constructor(private repos: Repositories) {}

  exportChapterMarkdown(chapterId: string): string {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);
    const draft = chapter.approved_draft_id ? this.repos.chapters.getDraft(chapter.approved_draft_id) : null;
    if (!draft) {
      throw new WorkflowConflictError("UNAPPROVED_CHAPTER_EXPORT", "Chapter has no approved draft");
    }

    return `# Chapter ${chapter.chapter_number}: ${chapter.title}\n\n${draft.prose}\n`;
  }

  exportFullNovelMarkdown(projectId: string, options?: { partial?: boolean }): string {
    return this.exportProject(projectId, options).content;
  }

  exportProject(projectId: string, options?: { partial?: boolean }): ProjectExportResult {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

    const bible = this.repos.projects.getActiveStoryBible(projectId);
    const chapters = this.repos.chapters.listChapters(projectId);
    const omittedChapterNumbers: number[] = [];
    const approved = chapters.filter((ch) => {
      if (ch.approved_draft_id && this.repos.chapters.getDraft(ch.approved_draft_id)) return true;
      omittedChapterNumbers.push(ch.chapter_number);
      return false;
    });

    if (omittedChapterNumbers.length > 0 && !options?.partial) {
      throw new WorkflowConflictError(
        "INCOMPLETE_PROJECT_EXPORT",
        `Unapproved chapters: ${omittedChapterNumbers.join(", ")}`,
      );
    }

    let doc = `# ${project.title}\n\n`;
    if (project.summary) doc += `> ${project.summary}\n\n`;
    if (bible) {
      doc += `**Genre:** ${project.genre} | **Inspiration:** ${project.inspiration_tradition}\n\n`;
      doc += `---\n\n`;
    }

    for (const ch of approved) {
      doc += this.exportChapterMarkdown(ch.id);
      doc += `\n\n---\n\n`;
    }

    return { content: doc, omittedChapterNumbers, partial: omittedChapterNumbers.length > 0 };
  }
}
