import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../providers/types.js";
import { DeterministicAuditor } from "./deterministic.auditor.js";
import { LlmAuditor } from "./llm.auditor.js";
import type { AuditResult, AuditIssue } from "../models/index.js";

export class ConsistencyAuditor {
  private deterministicAuditor: DeterministicAuditor;
  private llmAuditor: LlmAuditor;

  constructor(
    private repos: Repositories,
    provider: ModelProvider,
  ) {
    this.deterministicAuditor = new DeterministicAuditor(repos);
    this.llmAuditor = new LlmAuditor(repos, provider);
  }

  async auditDraft(chapterId: string, prose: string, opts?: { skipL2?: boolean }): Promise<AuditResult> {
    const l1Result = this.deterministicAuditor.auditDraft(chapterId, prose);
    const draft = this.repos.drafts.listDraftsForChapter(chapterId).find((d) => d.prose === prose)
      ?? this.repos.chapters.listDraftsForChapter(chapterId).find((d) => d.prose === prose);

    if (opts?.skipL2 || !draft) {
      if (draft) this.llmAuditor.recordSkip(draft.id);
      return { ...l1Result, l2_status: "not_run" };
    }

    const l2 = await this.llmAuditor.auditDraft(draft.id);
    return {
      ...l1Result,
      l2_score: l2.score ?? undefined,
      l2_status: l2.status,
      issues: [
        ...l1Result.issues,
        ...this.repos.audits.listFindings(l2.id).map((f) => ({
          type: (["termbase", "word_count", "forbidden_phrase", "continuity", "voice", "pacing", "beat_coverage", "thread_deadline", "dead_character", "possession"].includes(f.type)
            ? f.type
            : "continuity") as AuditIssue["type"],
          severity: (f.severity === "blocker" ? "critical" : f.severity) as AuditIssue["severity"],
          message: f.message,
          location: f.quoted_span ?? undefined,
          suggested_fix: f.suggested_fix ?? undefined,
        })),
      ],
      summary: `${l1Result.summary} L2: ${l2.status}.`,
    };
  }
}
