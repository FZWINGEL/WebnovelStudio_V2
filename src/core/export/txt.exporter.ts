import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { ProjectExportResult } from "./markdown.exporter.js";

export class TxtExporter {
  constructor(private repos: Repositories) {}

  exportFullNovelTxt(projectId: string, options?: { partial?: boolean }): string {
    return this.exportProject(projectId, options).content;
  }

  exportProject(projectId: string, options?: { partial?: boolean }): ProjectExportResult {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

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

    let txt = `=========================================\n`;
    txt += `${project.title.toUpperCase()}\n`;
    txt += `=========================================\n\n`;

    if (project.summary) {
      txt += `SYNOPSIS:\n${project.summary}\n\n`;
      txt += `-----------------------------------------\n\n`;
    }

    for (const ch of approved) {
      const draft = this.repos.chapters.getDraft(ch.approved_draft_id!)!;
      txt += `CHAPTER ${ch.chapter_number}: ${ch.title.toUpperCase()}\n\n`;
      txt += `${draft.prose}\n\n\n`;
      txt += `=========================================\n\n`;
    }

    return { content: txt, omittedChapterNumbers, partial: omittedChapterNumbers.length > 0 };
  }
}
