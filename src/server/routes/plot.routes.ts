import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { AuthoritativeCommitService } from "../../core/commit/authoritative-commit.service.js";
import { ThreadGenerator } from "../../core/outline/thread.generator.js";
import { sendMappedError } from "../errors.js";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";

export function createPlotRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const commit = new AuthoritativeCommitService(repos);
  const threads = new ThreadGenerator(repos, provider);

  router.post("/projects/:id/threads/generate", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const generator = invocation.request.provider ? new ThreadGenerator(repos, invocation.provider) : threads;
      const options = await generator.generateThreadOptions(req.params.id, invocation.completion);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/threads/select", (req, res) => {
    try {
      const optionId = String(req.body.optionId || "");
      if (!optionId) return res.status(400).json({ success: false, error: "optionId required" });
      const thread = threads.commitThreadOption(req.params.id, optionId);
      res.json({ success: true, data: thread });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/projects/:id/threads", (req, res) => {
    try {
      res.json({ success: true, data: repos.plot.listThreads(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/threads", (req, res) => {
    try {
      const result = commit.createThread(req.params.id, req.body);
      res.status(201).json({ success: true, data: result.thread, revision: result.revision });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.put("/threads/:id", (req, res) => {
    try {
      const result = commit.editThread(req.params.id, req.body);
      res.json({ success: true, data: result.thread, revision: result.revision });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.delete("/threads/:id", (req, res) => {
    try {
      const history = commit.retireThread(req.params.id);
      res.json({ success: true, message: "Thread retired", history });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  return router;
}
