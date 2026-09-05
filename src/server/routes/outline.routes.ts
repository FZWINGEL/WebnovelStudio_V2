import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { ArcPlanner } from "../../core/outline/arc.planner.js";
import { BeatGenerator } from "../../core/outline/beat.generator.js";
import { AuthoritativeCommitService } from "../../core/commit/authoritative-commit.service.js";
import { SettlementService } from "../../core/sync/settlement.service.js";
import { ContinuationService } from "../../core/story/continuation.service.js";
import { sendMappedError } from "../errors.js";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";

export function createOutlineRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const arcPlanner = new ArcPlanner(repos, provider);
  const beatGenerator = new BeatGenerator(repos, provider);
  const commit = new AuthoritativeCommitService(repos);
  const settlement = new SettlementService(repos, provider);
  const continuation = new ContinuationService(repos, provider);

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
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/arcs/generate", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const planner = invocation.request.provider ? new ArcPlanner(repos, invocation.provider) : arcPlanner;
      const { totalVolumes } = req.body;
      const options = await planner.generateArcOptions(req.params.id, totalVolumes || 3, invocation.completion);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/arcs/select", (req, res) => {
    try {
      const { optionId } = req.body;
      if (!optionId) return res.status(400).json({ success: false, error: "optionId required" });
      const arc = arcPlanner.commitArcOption(req.params.id, optionId);
      res.json({ success: true, data: arc });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/outline/generate", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const generator = invocation.request.provider ? new BeatGenerator(repos, invocation.provider) : beatGenerator;
      const { startChapter, chapterCount, arcId, focusHint } = req.body;
      const options = await generator.generateChapterPlanOptions(req.params.id, {
        startChapter: startChapter || 1,
        chapterCount: chapterCount || 5,
        arcId,
        focusHint,
      }, invocation.completion);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/chapters/workspace", (req, res) => {
    try {
      const { chapter_number, arc_id } = req.body;
      if (!chapter_number) return res.status(400).json({ success: false, error: "chapter_number required" });
      const chapter = repos.chapters.createWorkspace({
        project_id: req.params.id,
        chapter_number,
        arc_id,
      });
      res.status(201).json({ success: true, data: chapter });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/chapters/:id", (req, res) => {
    try {
      const chapter = repos.chapters.getChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });

      const drafts = repos.chapters.listDraftsForChapter(chapter.id);
      const approvedDraft = chapter.approved_draft_id
        ? repos.chapters.getDraft(chapter.approved_draft_id)
        : null;
      const planHistory = repos.revisions.listForTarget("chapter_plan", chapter.id);

      res.json({
        success: true,
        data: {
          ...chapter,
          drafts,
          approved_draft: approvedDraft,
          plan_revisions: planHistory,
        },
      });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.put("/chapters/:id/working-plan", (req, res) => {
    try {
      const updated = repos.chapters.saveWorkingPlan(req.params.id, req.body);
      if (!updated) return res.status(404).json({ success: false, error: "Chapter not found" });
      res.json({ success: true, data: updated });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/plan/commit", (req, res) => {
    try {
      const revision = commit.commitChapterPlan(req.params.id, req.body?.optionId);
      const chapter = repos.chapters.getChapter(req.params.id);
      res.json({ success: true, data: { chapter, revision } });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/plan/generate", async (req, res) => {
    try {
      const chapter = repos.chapters.getChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });
      const invocation = resolveGenerationInvocation(req.body, provider);
      const generator = invocation.request.provider ? new BeatGenerator(repos, invocation.provider) : beatGenerator;
      const options = await generator.generateChapterPlanOptions(chapter.project_id, {
        startChapter: chapter.chapter_number,
        chapterCount: 1,
        arcId: chapter.arc_id || undefined,
        focusHint: req.body?.focusHint,
      }, invocation.completion);
      res.json({ success: true, data: options });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.put("/chapters/:id", (req, res) => {
    try {
      const updated = repos.chapters.saveWorkingPlan(req.params.id, req.body);
      if (!updated) return res.status(404).json({ success: false, error: "Chapter not found" });
      res.json({ success: true, data: updated });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.delete("/chapters/:id", (req, res) => {
    try {
      const chapter = repos.chapters.retireChapter(req.params.id);
      if (!chapter) return res.status(404).json({ success: false, error: "Chapter not found" });
      res.json({ success: true, data: chapter, message: "Chapter retired" });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/settlement", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const draftId = String(req.body.draftId || repos.chapters.getChapter(req.params.id)?.approved_draft_id || "");
      const mode = req.body.mode === "unavailable" ? "unavailable" : "live";
      const result = await new SettlementService(repos, invocation.provider).analyze(req.params.id, draftId, mode, invocation.completion);
      res.json({ success: true, data: result });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/settlement-proposals/:id/decision", (req, res) => {
    try {
      const decided = settlement.decide(
        req.params.id,
        req.body.decision,
        req.body.decision_note,
        req.body.payload,
      );
      res.json({ success: true, data: decided });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/settlement/manual-summary", (req, res) => {
    try {
      const revision = settlement.commitManualSummary(req.params.id, req.body);
      res.json({ success: true, data: revision });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/settlement/manual-proposal", (req, res) => {
    try {
      const proposal = settlement.addManualProposal(req.params.id, req.body);
      res.json({ success: true, data: proposal });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/settlement/dismiss-stale", (req, res) => {
    try {
      const proposals = settlement.dismissStaleProposals(req.params.id, req.body?.note);
      res.json({ success: true, data: proposals });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/continue", (req, res) => {
    try {
      const next = continuation.continueFrom(req.params.id);
      res.json({ success: true, data: next });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/chapters/:id/reopen", (req, res) => {
    try {
      const result = continuation.reopen(req.params.id);
      res.json({ success: true, data: result });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/projects/:id/continuity/reconcile", (req, res) => {
    try {
      res.json({ success: true, data: continuation.reconcile(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  return router;
}
