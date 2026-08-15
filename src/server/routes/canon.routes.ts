import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { CanonManager } from "../../core/canon/canon.manager.js";
import { TermbaseManager } from "../../core/terms/termbase.manager.js";
import type { CanonEntityCategory, TermCategory } from "../../core/models/index.js";

export function createCanonRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const canonManager = new CanonManager(repos, provider);
  const termManager = new TermbaseManager(repos, provider);

  // --- Canon Entities ---
  router.get("/projects/:id/canon", (req, res) => {
    try {
      const category = req.query.category as CanonEntityCategory | undefined;
      const entities = canonManager.listCanon(req.params.id, category);
      res.json({ success: true, data: entities });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.post("/projects/:id/canon", (req, res) => {
    try {
      const entity = repos.canon.createEntity({
        ...req.body,
        project_id: req.params.id,
      });
      res.status(201).json({ success: true, data: entity });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.put("/canon/:id", (req, res) => {
    try {
      const updated = repos.canon.updateEntity(req.params.id, req.body);
      if (!updated) return res.status(404).json({ success: false, error: "Entity not found" });
      res.json({ success: true, data: updated });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.delete("/canon/:id", (req, res) => {
    try {
      repos.canon.deleteEntity(req.params.id);
      res.json({ success: true, message: "Entity deleted" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Generate Character Candidates
  router.post("/projects/:id/canon/generate-characters", async (req, res) => {
    try {
      const { roles } = req.body;
      const options = await canonManager.generateCharacterOptions(req.params.id, roles);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Commit Character Candidate Option
  router.post("/projects/:id/canon/select-character", (req, res) => {
    try {
      const { optionId } = req.body;
      if (!optionId) return res.status(400).json({ success: false, error: "optionId required" });
      const entity = canonManager.commitCharacterOption(req.params.id, optionId);
      res.json({ success: true, data: entity });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Generate World Entities Candidates
  router.post("/projects/:id/canon/generate-world", async (req, res) => {
    try {
      const options = await canonManager.generateWorldOptions(req.params.id);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Commit World Candidate Option
  router.post("/projects/:id/canon/select-world", (req, res) => {
    try {
      const { optionId } = req.body;
      if (!optionId) return res.status(400).json({ success: false, error: "optionId required" });
      const entity = canonManager.commitWorldOption(req.params.id, optionId);
      res.json({ success: true, data: entity });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // --- Termbase ---
  router.get("/projects/:id/termbase", (req, res) => {
    try {
      const category = req.query.category as TermCategory | undefined;
      const terms = termManager.getTerms(req.params.id, category);
      res.json({ success: true, data: terms });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.post("/projects/:id/termbase", (req, res) => {
    try {
      const term = termManager.addTerm({
        ...req.body,
        project_id: req.params.id,
      });
      res.status(201).json({ success: true, data: term });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.delete("/termbase/:id", (req, res) => {
    try {
      repos.termbase.deleteTerm(req.params.id);
      res.json({ success: true, message: "Term deleted" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.post("/projects/:id/termbase/extract", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text) return res.status(400).json({ success: false, error: "text is required for extraction" });
      const terms = await termManager.autoExtractTerms(req.params.id, text);
      res.json({ success: true, data: terms });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  return router;
}
