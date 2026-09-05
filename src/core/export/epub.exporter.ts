import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { ProjectExportResult } from "./markdown.exporter.js";

export class EpubExporter {
  constructor(private repos: Repositories) {}

  exportCleanHtml(projectId: string, options?: { partial?: boolean }): string {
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

    let html = `<!DOCTYPE html>
<html lang="${project.target_language || "en"}">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(project.title)}</title>
  <style>
    body { font-family: Georgia, serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 2rem; color: #111; }
    h1 { text-align: center; margin-bottom: 2rem; }
    h2 { margin-top: 3rem; border-bottom: 1px solid #ccc; padding-bottom: 0.5rem; }
    p { margin-bottom: 1.2rem; text-indent: 1.5rem; }
    .synopsis { font-style: italic; background: #f9f9f9; padding: 1rem; border-left: 4px solid #333; margin-bottom: 2rem; }
  </style>
</head>
<body>
  <h1>${escapeHtml(project.title)}</h1>
  ${project.summary ? `<div class="synopsis">${escapeHtml(project.summary)}</div>` : ""}
`;

    for (const ch of approved) {
      const draft = this.repos.chapters.getDraft(ch.approved_draft_id!)!;
      html += `  <section id="chapter-${ch.chapter_number}">\n`;
      html += `    <h2>Chapter ${ch.chapter_number}: ${escapeHtml(ch.title)}</h2>\n`;
      const paragraphs = draft.prose.split(/\n\n+/).filter(Boolean);
      for (const p of paragraphs) {
        html += `    <p>${escapeHtml(p.trim())}</p>\n`;
      }
      html += `  </section>\n`;
    }

    html += `</body>\n</html>`;
    return { content: html, omittedChapterNumbers, partial: omittedChapterNumbers.length > 0 };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
