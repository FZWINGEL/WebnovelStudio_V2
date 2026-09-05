import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { ChapterDeskService } from "../../core/chapter/chapter-desk.service.js";
import { WorkflowStateService } from "../../core/chapter/workflow-state.service.js";
import { publicReceipt, diffReceipts } from "../../core/context/context.receipt.js";
import { SegmentService } from "../../core/draft/segment.service.js";
import { ResumeService } from "../../core/draft/resume.service.js";
import { ChapterDrafter } from "../../core/draft/chapter.drafter.js";
import { providerRegistry } from "../../core/providers/index.js";
import { abortRunController, registerRunController, releaseRunController } from "../run-controller.js";
import { sendMappedError } from "../errors.js";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";

export function createChapterRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const desk = new ChapterDeskService(repos, provider);
  const workflow = new WorkflowStateService(repos);
  const segments = new SegmentService(repos, provider);
  const resume = new ResumeService(repos);

  router.get("/chapters/:id/workflow-state", (req, res) => {
    try {
      res.json({ success: true, data: workflow.getState(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/chapters/:id/desk", (req, res) => {
    try {
      res.json({ success: true, data: desk.snapshot(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/receipts/:id", (req, res) => {
    try {
      const receipt = repos.runs.getReceipt(req.params.id);
      if (!receipt) return res.status(404).json({ success: false, error: "Receipt not found" });
      res.json({ success: true, data: publicReceipt(receipt) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/receipts/:id/diff/:otherId", (req, res) => {
    try {
      const a = repos.runs.getReceipt(req.params.id);
      const b = repos.runs.getReceipt(req.params.otherId);
      if (!a || !b) return res.status(404).json({ success: false, error: "Receipt not found" });
      res.json({ success: true, data: diffReceipts(a, b) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/desk/plan", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const generated = await desk.generateBeatAlternatives(req.params.id, {
        provider: invocation.provider,
        ...invocation.completion,
      });
      res.json({ success: true, data: generated });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/desk/write", async (req, res) => {
    const runId = typeof req.body?.runId === "string" && req.body.runId ? req.body.runId : uuidv4();
    const controller = registerRunController(runId);
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const completion = {
        ...invocation.completion,
        ...(typeof req.body?.temperature === "number" ? { temperature: req.body.temperature } : {}),
      };
      const chapter = repos.chapters.getChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });
      const existing = repos.runs.getRun(runId);
      if (!existing) {
        const { signal: _signal, ...storedOptions } = completion;
        const mode = req.body?.mode === "beat_by_beat" ? "beat_by_beat" : "chapter";
        repos.runs.createRun({
          id: runId,
          project_id: chapter.project_id,
          stage: "draft",
          reference_id: chapter.id,
          frozen_request: { chapterId: chapter.id, mode, beats: chapter.beats, ...storedOptions },
          provider: invocation.provider.name,
          model: invocation.request.model || invocation.provider.name,
          options: storedOptions,
          status: "queued",
        });
      }
      const current = repos.runs.getRun(runId);
      const activeProvider = current?.provider && current.provider !== invocation.provider.name
        ? providerRegistry.get(current.provider)
        : invocation.provider;
      const draftOptions = {
        chapterId: req.params.id,
        runId,
        modelName: invocation.request.model ?? req.body?.modelName,
        signal: controller.signal,
        ...completion,
      };
      const recordedMode = current?.frozen_request.mode === "beat_by_beat" ? "beat_by_beat" : "chapter";
      const activeDrafter = new ChapterDrafter(repos, activeProvider);
      const draft = recordedMode === "beat_by_beat"
        ? await activeDrafter.draftBeatByBeat(req.params.id, draftOptions)
        : await activeDrafter.draftChapter(draftOptions);
      res.json({ success: true, data: { draft, run: repos.runs.getRun(runId) } });
    } catch (e: unknown) {
      sendMappedError(res, e);
    } finally {
      releaseRunController(runId);
    }
  });

  router.post("/drafts/:id/segments/:segmentId/replace", async (req, res) => {
    const runId = typeof req.body?.runId === "string" && req.body.runId ? req.body.runId : uuidv4();
    const controller = registerRunController(runId);
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const existing = repos.runs.getRun(runId);
      const activeProvider = existing?.provider && existing.provider !== invocation.provider.name
        ? providerRegistry.get(existing.provider)
        : invocation.provider;
      const result = await segments.replaceSegment(req.params.id, req.params.segmentId, {
        instruction: req.body?.instruction,
        runId,
        signal: controller.signal,
        provider: activeProvider,
        ...invocation.completion,
      });
      res.json({ success: true, data: result });
    } catch (e: unknown) {
      sendMappedError(res, e);
    } finally {
      releaseRunController(runId);
    }
  });

  router.get("/drafts/:id/segments", (req, res) => {
    try {
      res.json({ success: true, data: segments.ensureSegments(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/runs/:id/resume", (req, res) => {
    try {
      abortRunController(req.params.id);
      const run = resume.createResumeRun(req.params.id);
      res.json({ success: true, data: run });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/runs/interrupt-orphans", (_req, res) => {
    res.json({ success: true, data: { interrupted: resume.interruptOrphans() } });
  });

  return router;
}
