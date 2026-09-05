import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { ChapterDrafter } from "../../core/draft/chapter.drafter.js";
import { RevisionEngine } from "../../core/draft/revision.engine.js";
import { DraftRevisionService } from "../../core/draft/draft-revision.service.js";
import { DeterministicAuditor } from "../../core/audit/deterministic.auditor.js";
import { ApprovalService } from "../../core/audit/approval.service.js";
import { RepairService } from "../../core/audit/repair.service.js";
import { initSSE } from "../sse.js";
import { abortRunController, registerRunController, releaseRunController } from "../run-controller.js";
import { sendMappedError } from "../errors.js";
import { v4 as uuidv4 } from "uuid";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";

export function createDraftRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const drafter = new ChapterDrafter(repos, provider);
  const revisionEngine = new RevisionEngine(provider);
  const revisionService = new DraftRevisionService(repos);
  const l1 = new DeterministicAuditor(repos);
  const approval = new ApprovalService(repos);
  const repair = new RepairService(repos, provider);

  router.put("/chapters/:id/working-prose", (req, res) => {
    try {
      revisionService.saveWorkingProse(req.params.id, String(req.body.prose || ""));
      res.json({ success: true, data: repos.drafts.getWorkingProse(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/draft-revisions", (req, res) => {
    try {
      const draft = revisionService.saveRevision(req.params.id, {
        prose: req.body.prose,
        origin: "hand_edited",
      });
      res.json({ success: true, data: draft });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/generate", async (req, res) => {
    const runId = uuidv4();
    const controller = registerRunController(runId);
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const activeDrafter = invocation.request.provider
        ? new ChapterDrafter(repos, invocation.provider)
        : drafter;
      const draft = await activeDrafter.draftChapter({
        chapterId: req.params.id,
        modelName: invocation.request.model ?? req.body?.modelName,
        temperature: req.body?.temperature,
        signal: controller.signal,
        runId,
        ...invocation.completion,
      });
      res.json({ success: true, data: { draft, run: repos.runs.getRun(runId) } });
    } catch (e: unknown) {
      sendMappedError(res, e);
    } finally {
      releaseRunController(runId);
    }
  });

  router.post("/runs/:id/stop", (req, res) => {
    try {
      abortRunController(req.params.id);
      const run = repos.runs.requestCancel(req.params.id);
      if (!run) return res.status(404).json({ success: false, error: "Run not found" });
      res.json({ success: true, data: run });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/runs/:id", (req, res) => {
    try {
      const run = repos.runs.getRun(req.params.id);
      if (!run) return res.status(404).json({ success: false, error: "Run not found" });
      const receipt = run.context_receipt_id ? repos.runs.getReceipt(run.context_receipt_id) : null;
      res.json({ success: true, data: { ...run, receipt } });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });
  router.get("/chapters/:id/context", (req, res) => {
    try {
      const context = drafter.getCompiledContext(req.params.id);
      res.json({ success: true, data: context });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Draft chapter (synchronous completion)
  router.post("/chapters/:id/draft", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const activeDrafter = invocation.request.provider
        ? new ChapterDrafter(repos, invocation.provider)
        : drafter;
      const { temperature, mode } = req.body;
      const modelName = invocation.request.model ?? req.body?.modelName;
      let draft;

      if (mode === "beat_by_beat") {
        draft = await activeDrafter.draftBeatByBeat(req.params.id, {
          modelName,
          temperature,
          ...invocation.completion,
        });
      } else {
        draft = await activeDrafter.draftChapter({
          chapterId: req.params.id,
          modelName,
          temperature,
          ...invocation.completion,
        });
      }

      res.json({ success: true, data: draft });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Live streaming draft generation via Server-Sent Events (SSE)
  router.get("/chapters/:id/draft/stream", async (req, res) => {
    const sse = initSSE(res);
    const runId = uuidv4();
    const controller = registerRunController(runId);
    let finished = false;
    req.on("close", () => {
      if (finished) return;
      controller.abort();
      repos.runs.requestCancel(runId);
    });
    try {
      sse.sendEvent("started", { chapterId: req.params.id, runId });
      const modelName = req.query.modelName as string | undefined;
      const temperature = req.query.temperature ? parseFloat(req.query.temperature as string) : undefined;
      let tokens = 0;

      const draft = await drafter.draftChapter({
        chapterId: req.params.id,
        modelName,
        temperature,
        signal: controller.signal,
        runId,
        callbacks: {
          onToken: (token) => {
            tokens += 1;
            sse.sendDelta(token);
            if (tokens % 20 === 0) sse.sendEvent("progress", { tokens });
          },
          onError: (err) => {
            sse.sendError(err.message);
          },
          onComplete: (fullText) => {
            sse.sendEvent("progress", { tokens, length: fullText.length });
          },
        },
      });

      const run = repos.runs.getRun(runId);
      if (run?.status === "cancelled" || controller.signal.aborted) {
        sse.sendEvent("cancelled", { runId, draftId: draft.id });
      } else {
        sse.sendEvent("completed", { length: draft.prose.length, draftId: draft.id });
      }
      finished = true;
      sse.close();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (controller.signal.aborted || /abort/i.test(msg)) {
        sse.sendEvent("cancelled", { error: msg });
      } else {
        sse.sendError(msg);
      }
      finished = true;
      sse.close();
    } finally {
      releaseRunController(runId);
    }
  });

  router.post("/chapters/:id/audits/l1", (req, res) => {
    try {
      const draftId = String(req.body.draftId || "");
      if (!draftId) return res.status(400).json({ success: false, error: "draftId required" });
      const result = l1.persistForDraft(draftId);
      res.json({ success: true, data: { result, run: repos.audits.latestL1(draftId), findings: repos.audits.listFindings(repos.audits.latestL1(draftId)!.id) } });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/findings/:id/waiver", (req, res) => {
    try {
      const rationale = String(req.body.rationale || "");
      if (!rationale) return res.status(400).json({ success: false, error: "rationale required" });
      const waiver = repos.audits.addWaiver(req.params.id, rationale);
      res.json({ success: true, data: waiver });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/findings/:id/repair", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const activeRepair = invocation.request.provider
        ? new RepairService(repos, invocation.provider)
        : repair;
      const draft = await activeRepair.repairFinding(req.params.id, invocation.completion);
      res.json({ success: true, data: draft });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });
  router.post("/drafts/:id/audit", (_req, res) => {
    res.status(410).json({
      success: false,
      error: "Combined audit retired. Use POST /chapters/:id/audits/l1 and POST /drafts/:id/audits/l2.",
    });
  });

  // Approve a draft as the final chapter text
  router.post("/drafts/:id/approve", (req, res) => {
    try {
      const draft = approval.approveDraft(req.params.id, req.body?.expectedRevision, req.body?.waiverIds || []);
      res.json({ success: true, data: draft });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/drafts/:id/sync-canon", (_req, res) => {
    res.status(410).json({
      success: false,
      error: "sync-canon retired. Use POST /chapters/:id/settlement and proposal decisions.",
    });
  });

  router.post("/projects/:id/canon/apply-proposal", (_req, res) => {
    res.status(410).json({
      success: false,
      error: "Ungated apply-proposal retired. Accept settlement proposals individually.",
    });
  });

  // Interactive Passage Revision
  router.post("/drafts/revise", async (req, res) => {
    try {
      const { selectedText, action, customInstruction, surroundingContext } = req.body;
      if (!selectedText || !action) {
        return res.status(400).json({ success: false, error: "selectedText and action are required" });
      }

      const revisedText = await revisionEngine.revisePassage({
        selectedText,
        action,
        customInstruction,
        surroundingContext,
      });

      res.json({ success: true, data: { revisedText } });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  return router;
}
