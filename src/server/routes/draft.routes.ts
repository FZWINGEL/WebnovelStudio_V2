import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { ChapterDrafter } from "../../core/draft/chapter.drafter.js";
import { RevisionEngine } from "../../core/draft/revision.engine.js";
import { ConsistencyAuditor } from "../../core/audit/consistency.auditor.js";
import { CanonSyncEngine } from "../../core/sync/canon.sync.js";
import { initSSE } from "../sse.js";

export function createDraftRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const drafter = new ChapterDrafter(repos, provider);
  const revisionEngine = new RevisionEngine(provider);
  const auditor = new ConsistencyAuditor(repos, provider);
  const canonSync = new CanonSyncEngine(repos, provider);

  // Preview compiled context packet for a chapter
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
      const { modelName, temperature, mode } = req.body;
      let draft;

      if (mode === "beat_by_beat") {
        draft = await drafter.draftBeatByBeat(req.params.id, { modelName, temperature });
      } else {
        draft = await drafter.draftChapter({
          chapterId: req.params.id,
          modelName,
          temperature,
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
    try {
      const modelName = req.query.modelName as string | undefined;
      const temperature = req.query.temperature ? parseFloat(req.query.temperature as string) : undefined;

      const draft = await drafter.draftChapter({
        chapterId: req.params.id,
        modelName,
        temperature,
        callbacks: {
          onToken: (token) => {
            sse.sendToken(token);
          },
          onError: (err) => {
            sse.sendError(err.message);
          },
          onComplete: (fullText) => {
            sse.sendEvent("completed", { length: fullText.length });
          },
        },
      });

      sse.sendEvent("draft_saved", draft);
      sse.close();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      sse.sendError(msg);
      sse.close();
    }
  });

  // Audit a chapter draft (L1 + L2)
  router.post("/drafts/:id/audit", async (req, res) => {
    try {
      const draft = repos.chapters.getDraft(req.params.id);
      if (!draft) return res.status(404).json({ success: false, error: "Draft not found" });

      const auditResult = await auditor.auditDraft(draft.chapter_id, draft.prose);
      repos.chapters.updateDraftAudit(draft.id!, auditResult);

      res.json({ success: true, data: auditResult });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Approve a draft as the final chapter text
  router.post("/drafts/:id/approve", (req, res) => {
    try {
      repos.chapters.approveDraft(req.params.id);
      const draft = repos.chapters.getDraft(req.params.id);
      res.json({ success: true, data: draft });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Analyze approved draft for Canon sync updates
  router.post("/drafts/:id/sync-canon", async (req, res) => {
    try {
      const draft = repos.chapters.getDraft(req.params.id);
      if (!draft) return res.status(404).json({ success: false, error: "Draft not found" });

      const proposals = await canonSync.analyzeDraftForCanonUpdates(draft.chapter_id, draft.prose);
      res.json({ success: true, data: proposals });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
  });

  // Apply a canon update proposal
  router.post("/projects/:id/canon/apply-proposal", (req, res) => {
    try {
      const { proposal } = req.body;
      if (!proposal) return res.status(400).json({ success: false, error: "proposal object required" });

      canonSync.applyProposal(req.params.id, proposal);
      res.json({ success: true, message: "Proposal applied to canon" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ success: false, error: msg });
    }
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
