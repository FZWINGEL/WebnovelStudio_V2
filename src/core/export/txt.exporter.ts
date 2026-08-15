import type { Repositories } from "../../db/repositories/index.js";

export class TxtExporter {
  constructor(private repos: Repositories) {}

  exportFullNovelTxt(projectId: string): string {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

    const chapters = this.repos.chapters.listChapters(projectId);

    let txt = `=========================================\n`;
    txt += `${project.title.toUpperCase()}\n`;
    txt += `=========================================\n\n`;

    if (project.summary) {
      txt += `SYNOPSIS:\n${project.summary}\n\n`;
      txt += `-----------------------------------------\n\n`;
    }

    for (const ch of chapters) {
      const draft = ch.approved_draft_id 
        ? this.repos.chapters.getDraft(ch.approved_draft_id)
        : this.repos.chapters.listDraftsForChapter(ch.id!)[0];

      txt += `CHAPTER ${ch.chapter_number}: ${ch.title.toUpperCase()}\n\n`;
      if (draft) {
        txt += `${draft.prose}\n\n\n`;
      } else {
        txt += `[Draft Pending]\n\n\n`;
      }
      txt += `=========================================\n\n`;
    }

    return txt;
  }
}
