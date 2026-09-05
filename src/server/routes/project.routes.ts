import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { StoryBibleManager } from "../../core/story/bible.manager.js";
import { OptionService } from "../../core/option/option.service.js";
import { sendMappedError } from "../errors.js";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";
import { buildSetupChecklist } from "../../core/story/setup-checklist.js";

export function createProjectRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const bibleManager = new StoryBibleManager(repos, provider);
  const options = new OptionService(repos);

  // List all projects
  router.get("/projects", (req, res) => {
    try {
      const projects = repos.projects.listProjects();
      res.json({ success: true, data: projects });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Create project
  router.post("/projects", (req, res) => {
    try {
      const { title, slug, genre, sub_genre, target_language, inspiration_tradition, summary } = req.body;
      if (!title || !slug) {
        return res.status(400).json({ success: false, error: "Title and slug are required" });
      }

      const project = repos.projects.createProject({
        title,
        slug,
        genre: genre || "cultivation",
        sub_genre,
        target_language: target_language || "en",
        inspiration_tradition: inspiration_tradition || "translated_cultivation",
        summary,
      });

      res.status(201).json({ success: true, data: project });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Get project with active story bible
  router.get("/projects/:id", (req, res) => {
    try {
      const project = repos.projects.getProject(req.params.id);
      if (!project) {
        return res.status(404).json({ success: false, error: "Project not found" });
      }

      const bible = repos.projects.getActiveStoryBible(project.id);
      res.json({ success: true, data: { ...project, story_bible: bible } });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.get("/projects/:id/setup-checklist", (req, res) => {
    try {
      res.json({ success: true, data: buildSetupChecklist(repos, req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/setup-checklist/terminology", (req, res) => {
    try {
      const project = repos.projects.markTerminologyReviewed(req.params.id);
      if (!project) return res.status(404).json({ success: false, error: "Project not found" });
      res.json({ success: true, data: buildSetupChecklist(repos, req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  // Update project
  router.put("/projects/:id", (req, res) => {
    try {
      const updated = repos.projects.updateProject(req.params.id, req.body);
      if (!updated) {
        return res.status(404).json({ success: false, error: "Project not found" });
      }
      res.json({ success: true, data: updated });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Delete project
  router.delete("/projects/:id", (req, res) => {
    try {
      repos.projects.deleteProject(req.params.id);
      res.json({ success: true, message: "Project deleted" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Generate Premise / Bible Options
  router.post("/projects/:id/bible/generate", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const manager = invocation.request.provider ? new StoryBibleManager(repos, invocation.provider) : bibleManager;
      const { count, toneHint, themeHints } = req.body;
      const options = await manager.generatePremiseOptions(req.params.id, {
        count,
        toneHint,
        themeHints,
      }, invocation.completion);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Get Premise Options
  router.get("/projects/:id/bible/options", (req, res) => {
    try {
      const options = bibleManager.getPremiseOptions(req.params.id);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Commit chosen Premise Option into active Story Bible
  router.post("/projects/:id/bible/select", (req, res) => {
    try {
      const { optionId } = req.body;
      if (!optionId) {
        return res.status(400).json({ success: false, error: "optionId is required" });
      }

      const bible = bibleManager.commitPremiseOption(req.params.id, optionId);
      res.json({ success: true, data: bible });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.get("/projects/:id/options", (req, res) => {
    try {
      const stage = String(req.query.stage || "premise");
      const listing = req.query.listing === "all" ? "all" : "latest";
      const referenceId = typeof req.query.referenceId === "string" ? req.query.referenceId : null;
      res.json({ success: true, data: options.list(req.params.id, stage, referenceId, listing) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/projects/:id/options/runs", (req, res) => {
    try {
      const stage = String(req.query.stage || "premise");
      const referenceId = typeof req.query.referenceId === "string" ? req.query.referenceId : null;
      res.json({ success: true, data: options.previousRuns(req.params.id, stage, referenceId) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/options/compare", (req, res) => {
    try {
      res.json({ success: true, data: options.compare(String(req.body.leftId), String(req.body.rightId)) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/options/merge-preview", (req, res) => {
    try {
      res.json({ success: true, data: options.mergePreview(req.body.optionIds || []) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/options/edit", (req, res) => {
    try {
      res.json({ success: true, data: options.saveEdited(String(req.body.parentId), req.body) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/options/merge", (req, res) => {
    try {
      res.json({ success: true, data: options.saveMerged(req.body.optionIds || []) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/options/commit", (req, res) => {
    try {
      const optionId = String(req.body.optionId || "");
      const option = repos.options.getOption(optionId);
      if (!option || option.project_id !== req.params.id) {
        return res.status(404).json({ success: false, error: "Option not found" });
      }
      if (option.stage === "premise") {
        const bible = bibleManager.commitPremiseOption(req.params.id, optionId);
        return res.json({ success: true, data: { option, bible } });
      }
      res.json({ success: true, data: options.commit(optionId) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  return router;
}
