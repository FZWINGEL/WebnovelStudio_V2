import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { ArcPlanner } from "../../core/outline/arc.planner.js";
import { BeatGenerator } from "../../core/outline/beat.generator.js";

export function createOutlineRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const arcPlanner = new ArcPlanner(repos, provider);
  const beatGenerator = new BeatGenerator(repos, provider);

  // List all arcs and chapters for project
  router.get("/projects/:id/outline", (req, res) => {
    try {
      const arcs = repos.plot.listArcs(req.params.id);
      const chapters = repos.chapters.listChapters(req.params.id);
      const threads = repos.plot.listThreads(req.params.id);

      res.json({
        success: true,
        data: {
          arcs,
          chapters,
          threads,
        },
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Generate Story Arcs
  router.post("/projects/:id/arcs/generate", async (req, res) => {
    try {
      const { totalVolumes } = req.body;
      const arcs = await arcPlanner.planArcs(req.params.id, totalVolumes || 3);
      res.json({ success: true, data: arcs });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Generate Chapter Outlines / Beat Sheets
  router.post("/projects/:id/outline/generate", async (req, res) => {
    try {
      const { startChapter, chapterCount, arcId, focusHint } = req.body;
      const chapters = await beatGenerator.generateChapterOutlines(req.params.id, {
        startChapter: startChapter || 1,
        chapterCount: chapterCount || 5,
        arcId,
        focusHint,
      });

      res.json({ success: true, data: chapters });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Get specific chapter details, beats, and drafts
  router.get("/chapters/:id", (req, res) => {
    try {
      const chapter = repos.chapters.getChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });

      const drafts = repos.chapters.listDraftsForChapter(chapter.id!);
      const approvedDraft = chapter.approved_draft_id 
        ? repos.chapters.getDraft(chapter.approved_draft_id)
        : null;

      res.json({
        success: true,
        data: {
          ...chapter,
          drafts,
          approved_draft: approvedDraft,
        },
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Update chapter metadata or beats
  router.put("/chapters/:id", (req, res) => {
    try {
      const updated = repos.chapters.updateChapter(req.params.id, req.body);
      if (!updated) return res.status(404).json({ success: false, error: "Chapter not found" });
      res.json({ success: true, data: updated });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Delete chapter
  router.delete("/chapters/:id", (req, res) => {
    try {
      repos.chapters.deleteChapter(req.params.id);
      res.json({ success: true, message: "Chapter deleted" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  return router;
}
