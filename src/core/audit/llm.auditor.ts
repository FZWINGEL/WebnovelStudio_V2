import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage } from "../providers/types.js";
import { ProviderError } from "../providers/types.js";
import { AuditIssueSchema, type AuditIssue } from "../models/index.js";
import type { AuditRunRecord } from "../models/audit.types.js";
import { ApprovalService } from "./approval.service.js";
import type { PlanningCompletionOptions } from "../providers/planning-generation.js";
import { executeTrackedGeneration } from "../providers/tracked-generation.js";

type AuditFingerprint = ReturnType<ApprovalService["currentFingerprint"]> & {
  planRevisionId: string | null;
};

const L2ResponseSchema = z.object({
  passed: z.boolean(),
  l2_score: z.number().min(0).max(100),
  issues: z.array(AuditIssueSchema.extend({
    quoted_span: z.string().optional(),
    location: z.string().optional(),
  })),
  summary: z.string(),
});

export class LlmAuditor {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider,
  ) {}

  recordSkip(draftId: string): AuditRunRecord {
    return this.persist(draftId, "not_run", { summary: "L2 skipped", score: null });
  }

  async auditDraft(draftId: string, opts?: { skip?: boolean; completion?: PlanningCompletionOptions }): Promise<AuditRunRecord> {
    if (opts?.skip) return this.recordSkip(draftId);
    const draft = this.repos.drafts.getDraft(draftId) ?? this.repos.chapters.getDraft(draftId);
    if (!draft) throw new Error(`Draft ${draftId} not found`);
    const chapter = this.repos.chapters.getChapter(draft.chapter_id);
    if (!chapter) throw new Error(`Chapter ${draft.chapter_id} not found`);
    // Capture the exact state inspected before any provider await. If a plan,
    // canon, or termbase revision changes during the request, the result is
    // persisted as failed with this old fingerprint rather than looking current.
    const current = new ApprovalService(this.repos).currentFingerprint(draft.chapter_id, draft.prose);
    const fingerprint: AuditFingerprint = {
      ...current,
      planRevisionId: chapter.active_plan_revision_id ?? null,
    };
    const bible = this.repos.projects.getActiveStoryBible(chapter.project_id);
    const activeEntities = this.repos.canon.getEntitiesByIds(chapter.active_canon_ids);

    const messages: ModelMessage[] = [
      { role: "system", content: "You are a master consistency auditor. Output valid JSON matching the schema." },
      {
        role: "user",
        content: `You are a continuity editor and consistency auditor for a web novel.
Audit the following chapter draft for narrative consistency.

Canon Context:
- Story Premise: ${bible?.premise || "N/A"}
- Chapter Target: ${chapter.summary}
- Active Entities:
${activeEntities.map((e) => `- ${e.name}`).join("\n")}

Draft Prose to Audit:
"""
${draft.prose}
"""

Provide passed, l2_score, issues (each with a quoted_span when possible), and summary.`,
      },
    ];

    const { runId, ...completion } = opts?.completion || {};
    const tracked = await executeTrackedGeneration({
      repos: this.repos,
      provider: this.provider,
      projectId: chapter.project_id,
      stage: "audit_l2",
      referenceId: draft.id,
      runId,
      receipt: {
        chapterId: chapter.id,
        planRevisionId: fingerprint.planRevisionId,
        canonRevisionSetHash: fingerprint.canonHash,
        termbaseRevisionSetHash: fingerprint.termHash,
        sources: [
          { id: draft.id, kind: "draft", included: true, knowledgeScope: "draft" },
          { id: chapter.id, kind: "chapter_plan", included: true, revisionId: fingerprint.planRevisionId, knowledgeScope: "plan" },
        ],
      },
      messages,
      completion: { temperature: 0.3, ...completion },
      invoke: (provider, input, options) => provider.generateStructured(input, L2ResponseSchema, options),
    });

    if (tracked.run.status !== "completed" || tracked.result === null) {
      const error = tracked.error || new Error(`L2 audit ${tracked.run.status}`);
      return this.persist(draftId, this.mapFailure(error), {
        summary: error.message,
        score: null,
        error: error.message,
      }, fingerprint);
    }

    const after = new ApprovalService(this.repos).currentFingerprint(draft.chapter_id, draft.prose);
    const stillCurrent = after.inputHash === fingerprint.inputHash
      && after.proseHash === fingerprint.proseHash
      && after.canonHash === fingerprint.canonHash
      && after.termHash === fingerprint.termHash
      && (this.repos.chapters.getChapter(draft.chapter_id)?.active_plan_revision_id ?? null) === fingerprint.planRevisionId;
    if (!stillCurrent) {
      return this.persist(draftId, "failed", {
        summary: "L2 result discarded because the inspected plan, canon, termbase, or draft changed while it was running.",
        score: null,
        error: "L2 input changed while audit was running",
      }, fingerprint);
    }

    try {
      const result = tracked.result;
      const status = result.issues.length > 0 || !result.passed ? "issues_found" : "passed";
      const run = this.persist(draftId, status, {
        summary: result.summary,
        score: result.l2_score,
        issues: result.issues,
      }, fingerprint);
      return run;
    } catch (error) {
      const status = error instanceof ProviderError && error.failure.kind === "parse" ? "unavailable" : this.mapFailure(error);
      return this.persist(draftId, status, {
        summary: error instanceof Error ? error.message : String(error),
        score: null,
        error: error instanceof Error ? error.message : String(error),
      }, fingerprint);
    }
  }

  private mapFailure(error: unknown): "unavailable" | "failed" {
    if (error instanceof ProviderError) {
      if (error.failure.kind === "parse" || error.failure.kind === "network") return "unavailable";
      return "failed";
    }
    if (error && typeof error === "object" && "issues" in error) return "unavailable";
    return "failed";
  }

  private persist(
    draftId: string,
    status: AuditRunRecord["status"],
    extra: { summary: string | null; score: number | null; issues?: AuditIssue[]; error?: string | null },
    fingerprint?: AuditFingerprint,
  ): AuditRunRecord {
    const draft = this.repos.drafts.getDraft(draftId) ?? this.repos.chapters.getDraft(draftId);
    if (!draft) throw new Error(`Draft ${draftId} not found`);
    const chapter = this.repos.chapters.getChapter(draft.chapter_id)!;
    const fp = fingerprint || {
      ...new ApprovalService(this.repos).currentFingerprint(draft.chapter_id, draft.prose),
      planRevisionId: chapter.active_plan_revision_id ?? null,
    };
    const run = this.repos.audits.createRun({
      draft_id: draft.id,
      layer: "l2",
      status,
      input_hash: fp.inputHash,
      prose_hash: fp.proseHash,
      plan_revision_id: fp.planRevisionId,
      canon_revision_set_hash: fp.canonHash,
      termbase_revision_set_hash: fp.termHash,
      rule_set_version: "l2-v1",
      score: extra.score,
      summary: extra.summary,
      error: extra.error ?? null,
    });
    for (const issue of extra.issues || []) {
      this.repos.audits.addFinding({
        audit_run_id: run.id,
        draft_id: draft.id,
        layer: "l2",
        type: issue.type,
        severity: issue.severity === "critical" ? "blocker" : issue.severity === "warning" ? "warning" : "info",
        message: issue.message,
        quoted_span: issue.location ?? (issue as { quoted_span?: string }).quoted_span ?? draft.prose.slice(0, 80),
        suggested_fix: issue.suggested_fix ?? null,
      });
    }
    return run;
  }
}
