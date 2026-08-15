import type { Repositories } from "../../db/repositories/index.js";

export class MarkdownExporter {
  constructor(private repos: Repositories) {}

  exportChapterMarkdown(chapterId: string): string {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);

    const draft = chapter.approved_draft_id 
      ? this.repos.chapters.getDraft(chapter.approved_draft_id)
      : this.repos.chapters.listDraftsForChapter(chapterId)[0];

    let md = `# Chapter ${chapter.chapter_number}: ${chapter.title}\n\n`;
    if (draft) {
      md += `${draft.prose}\n`;
    } else {
      md += `*Draft not yet written.*\n\nSummary: ${chapter.summary}\n`;
    }

    return md;
  }

  exportFullNovelMarkdown(projectId: string): string {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

    const bible = this.repos.projects.getActiveStoryBible(projectId);
    const chapters = this.repos.chapters.listChapters(projectId);

    let doc = `# ${project.title}\n\n`;
    if (project.summary) doc += `> ${project.summary}\n\n`;
    if (bible) {
      doc += `**Genre:** ${project.genre} | **Inspiration:** ${project.inspiration_tradition}\n\n`;
      doc += `---\n\n`;
    }

    for (const ch of chapters) {
      doc += this.exportChapterMarkdown(ch.id!);
      doc += `\n\n---\n\n`;
    }

    return doc;
  }
}
