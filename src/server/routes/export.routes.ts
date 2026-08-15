import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import { MarkdownExporter } from "../../core/export/markdown.exporter.js";
import { TxtExporter } from "../../core/export/txt.exporter.js";
import { EpubExporter } from "../../core/export/epub.exporter.js";

export function createExportRoutes(repos: Repositories): Router {
  const router = Router();
  const mdExporter = new MarkdownExporter(repos);
  const txtExporter = new TxtExporter(repos);
  const epubExporter = new EpubExporter(repos);

  // Export full novel
  router.get("/projects/:id/export", (req, res) => {
    try {
      const format = (req.query.format as string || "markdown").toLowerCase();
      const project = repos.projects.getProject(req.params.id);
      if (!project) return res.status(404).json({ success: false, error: "Project not found" });

      if (format === "txt" || format === "text") {
        const text = txtExporter.exportFullNovelTxt(project.id);
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${project.slug}.txt"`);
        return res.send(text);
      }

      if (format === "html" || format === "epub") {
        const html = epubExporter.exportCleanHtml(project.id);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${project.slug}.html"`);
        return res.send(html);
      }

      // Default: Markdown
      const markdown = mdExporter.exportFullNovelMarkdown(project.id);
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${project.slug}.md"`);
      return res.send(markdown);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Export single chapter Markdown
  router.get("/chapters/:id/export", (req, res) => {
    try {
      const chapter = repos.chapters.getChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });

      const markdown = mdExporter.exportChapterMarkdown(chapter.id!);
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="chapter-${chapter.chapter_number}.md"`);
      return res.send(markdown);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  return router;
}
