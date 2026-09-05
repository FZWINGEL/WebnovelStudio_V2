import { Router } from "express";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../../core/providers/types.js";
import { ReviewLedgerService } from "../../core/review/review-ledger.service.js";
import { LlmAuditor } from "../../core/audit/llm.auditor.js";
import { ResumeService } from "../../core/draft/resume.service.js";
import { sendMappedError } from "../errors.js";
import { resolveGenerationInvocation } from "../../core/providers/generation-request.js";

export function createReviewRoutes(repos: Repositories, provider: ModelProvider): Router {
  const router = Router();
  const ledger = new ReviewLedgerService(repos);
  const resume = new ResumeService(repos);

  router.get("/projects/:id/review-ledger", (req, res) => {
    try {
      res.json({ success: true, data: ledger.getLedger(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/drafts/:id/audits/l2", async (req, res) => {
    try {
      const invocation = resolveGenerationInvocation(req.body, provider);
      const skip = req.body?.skip === true;
      const activeL2 = new LlmAuditor(repos, invocation.provider);
      const run = skip
        ? activeL2.recordSkip(req.params.id)
        : await activeL2.auditDraft(req.params.id, { completion: invocation.completion });
      res.json({
        success: true,
        data: { run, findings: repos.audits.listFindings(run.id) },
      });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.get("/projects/:id/runs", (req, res) => {
    try {
      res.json({ success: true, data: repos.runs.listForProject(req.params.id) });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  void resume;
  return router;
}
