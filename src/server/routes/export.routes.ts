import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import { MarkdownExporter } from "../../core/export/markdown.exporter.js";
import { TxtExporter } from "../../core/export/txt.exporter.js";
import { EpubExporter } from "../../core/export/epub.exporter.js";
import { ReaderService } from "../../core/export/reader.service.js";
import { sendMappedError } from "../errors.js";

export function createExportRoutes(repos: Repositories): Router {
  const router = Router();
  const mdExporter = new MarkdownExporter(repos);
  const txtExporter = new TxtExporter(repos);
  const epubExporter = new EpubExporter(repos);
  const reader = new ReaderService(repos);

  router.get("/projects/:id/export", (req, res) => {
    try {
      const format = (req.query.format as string || "markdown").toLowerCase();
      const partial = req.query.partial === "true";
      const project = repos.projects.getProject(req.params.id);
      if (!project) return res.status(404).json({ success: false, error: "Project not found" });

      if (format === "txt" || format === "text") {
        const result = txtExporter.exportProject(project.id, { partial });
        if (partial) return res.json({ success: true, data: result });
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${project.slug}.txt"`);
        return res.send(result.content);
      }

      if (format === "html" || format === "epub") {
        const result = epubExporter.exportProject(project.id, { partial });
        if (partial) return res.json({ success: true, data: result });
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${project.slug}.html"`);
        return res.send(result.content);
      }

      const result = mdExporter.exportProject(project.id, { partial });
      if (partial) return res.json({ success: true, data: result });
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${project.slug}.md"`);
      return res.send(result.content);
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/chapters/:id/export", (req, res) => {
    try {
      const chapter = repos.chapters.getChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });

      const markdown = mdExporter.exportChapterMarkdown(chapter.id);
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="chapter-${chapter.chapter_number}.md"`);
      return res.send(markdown);
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/projects/:id/reader", (req, res) => {
    try {
      res.json({ success: true, data: reader.listApproved(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/chapters/:id/reader", (req, res) => {
    try {
      res.json({ success: true, data: reader.getApprovedChapter(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  return router;
}
