import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { CanonManager } from "../../core/canon/canon.manager.js";
import { TermbaseManager } from "../../core/terms/termbase.manager.js";
import { AuthoritativeCommitService } from "../../core/commit/authoritative-commit.service.js";
import { sendMappedError } from "../errors.js";
import type { CanonEntityCategory, TermCategory } from "../../core/models/index.js";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";

export function createCanonRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const canonManager = new CanonManager(repos, provider);
  const termManager = new TermbaseManager(repos, provider);
  const commit = new AuthoritativeCommitService(repos);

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
      const revision = commit.commitCanonPayload(req.params.id, req.body);
      const entity = repos.canon.getEntity(revision.target_id);
      res.status(201).json({ success: true, data: entity, revision });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.put("/canon/:id", (req, res) => {
    try {
      const result = commit.editCanon(req.params.id, req.body);
      res.json({ success: true, data: result.entity, revision: result.revision });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.delete("/canon/:id", (req, res) => {
    try {
      const history = commit.retireCanon(req.params.id);
      res.json({ success: true, message: "Entity retired", history });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  // Generate Character Candidates
  router.post("/projects/:id/canon/generate-characters", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const manager = invocation.request.provider ? new CanonManager(repos, invocation.provider) : canonManager;
      const { roles } = req.body;
      const options = await manager.generateCharacterOptions(req.params.id, roles, invocation.completion);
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
      const invocation = resolveGenerationInvocation(req.body, provider);
      const manager = invocation.request.provider ? new CanonManager(repos, invocation.provider) : canonManager;
      const options = await manager.generateWorldOptions(req.params.id, invocation.completion);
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
      sendMappedError(res, e);
    }
  });

  router.put("/termbase/:id", (req, res) => {
    try {
      const result = commit.editTerm(req.params.id, req.body);
      res.json({ success: true, data: result.term, revision: result.revision });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.delete("/termbase/:id", (req, res) => {
    try {
      const history = commit.retireTerm(req.params.id);
      res.json({ success: true, message: "Term retired", history });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/termbase/extract", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const manager = invocation.request.provider ? new TermbaseManager(repos, invocation.provider) : termManager;
      const { text } = req.body;
      if (!text) return res.status(400).json({ success: false, error: "text is required for extraction" });
      const terms = await manager.generateTermOptions(req.params.id, text, invocation.completion);
      res.json({ success: true, data: terms });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  router.post("/projects/:id/termbase/select", (req, res) => {
    try {
      const { optionId } = req.body;
      if (!optionId) return res.status(400).json({ success: false, error: "optionId required" });
      const term = termManager.commitTermOption(req.params.id, optionId);
      res.json({ success: true, data: term });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  return router;
}
