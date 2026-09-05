import type { Repositories } from "../../db/repositories/index.js";
import { publicReceipt } from "../context/context.receipt.js";

export class ReviewLedgerService {
  constructor(private repos: Repositories) {}

  getLedger(projectId: string) {
    const proposals = this.repos.chapters.listChapters(projectId).flatMap((chapter) =>
      this.repos.settlements.listForChapter(chapter.id).map((proposal) => ({
        ...proposal,
        chapter_number: chapter.chapter_number,
        deferrable: proposal.criticality === "deferrable",
      })),
    );
    const debt = this.repos.audits.listQualityDebt(projectId);
    const l2 = this.repos.chapters.listChapters(projectId).flatMap((chapter) => {
      const drafts = this.repos.drafts.listDraftsForChapter(chapter.id);
      const latest = drafts[0];
      if (!latest) return [];
      const run = this.repos.audits.latestL2(latest.id);
      return [{
        chapter_number: chapter.chapter_number,
        draft_id: latest.id,
        status: run?.status ?? "not_run",
        summary: run?.summary ?? "L2 has not been run",
        error: run?.error ?? null,
      }];
    });
    const runs = this.repos.runs.listForProject(projectId).map((run) => {
      const stored = run.context_receipt_id ? this.repos.runs.getReceipt(run.context_receipt_id) : null;
      return { ...run, receipt: stored ? publicReceipt(stored) : null };
    });
    return {
      proposals,
      qualityDebt: debt,
      l2,
      runs,
    };
  }
}
