import type { Repositories } from "../../db/repositories/index.js";
import type { ModelMessage, ModelProvider } from "../providers/types.js";
import { ProviderError } from "../providers/types.js";
import { WorkflowConflictError } from "../../db/errors.js";
import { DraftRevisionService } from "../draft/draft-revision.service.js";
import type { ChapterDraft } from "../models/index.js";
import type { PlanningCompletionOptions } from "../providers/planning-generation.js";
import { executeTrackedGeneration } from "../providers/tracked-generation.js";
import { ApprovalService } from "./approval.service.js";

export class RepairService {
  private revisions: DraftRevisionService;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider,
  ) {
    this.revisions = new DraftRevisionService(repos);
  }

  repairOfferedFor(draftId: string): boolean {
    const draft = this.repos.drafts.getDraft(draftId) ?? this.repos.chapters.getDraft(draftId);
    if (!draft) return false;
    return this.repos.drafts.listDraftsForChapter(draft.chapter_id).some(
      (child) => child.parent_draft_id === draftId && child.origin === "repair",
    );
  }

  async repairFinding(
    findingId: string,
    completion?: PlanningCompletionOptions,
  ): Promise<ChapterDraft> {
    const finding = this.repos.audits.getFinding(findingId);
    if (!finding) throw new WorkflowConflictError("FINDING_NOT_FOUND", `Finding ${findingId} not found`);
    const draft = this.repos.drafts.getDraft(finding.draft_id) ?? this.repos.chapters.getDraft(finding.draft_id);
    if (!draft) throw new WorkflowConflictError("DRAFT_NOT_FOUND", `Draft ${finding.draft_id} not found`);
    if (this.repairOfferedFor(draft.id)) {
      throw new WorkflowConflictError("REPAIR_ALREADY_OFFERED", "This draft already has a Repair candidate");
    }

    const instruction = finding.suggested_fix
      || `Repair this chapter prose finding: ${finding.message}`;
    const selectedText = finding.quoted_span && draft.prose.includes(finding.quoted_span)
      ? finding.quoted_span
      : draft.prose;
    const surroundingContext = selectedText === draft.prose ? undefined : draft.prose.slice(0, 800);
    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are an elite prose polisher and revision assistant. Output only the revised replacement prose.",
      },
      {
        role: "user",
        content: `You are a line editor for a web novel.
Rewrite the following passage according to the revision goal.

Revision Goal: Repair this chapter prose. ${instruction}
${surroundingContext ? `Surrounding Context:\n${surroundingContext}\n` : ""}

Passage to Revise:
"""
${selectedText}
"""

Output ONLY the revised replacement prose without introductory commentary or markdown fences.`,
      },
    ];
    const fingerprint = new ApprovalService(this.repos).currentFingerprint(draft.chapter_id, draft.prose);
    const chapter = this.repos.chapters.getChapter(draft.chapter_id)!;
    const { runId, ...selectedCompletion } = completion || {};
    const tracked = await executeTrackedGeneration({
      repos: this.repos,
      provider: this.provider,
      projectId: chapter.project_id,
      stage: "repair",
      referenceId: draft.id,
      runId,
      receipt: {
        chapterId: chapter.id,
        planRevisionId: chapter.active_plan_revision_id ?? null,
        canonRevisionSetHash: fingerprint.canonHash,
        termbaseRevisionSetHash: fingerprint.termHash,
        sources: [
          { id: draft.id, kind: "draft", included: true, knowledgeScope: "draft" },
          { id: finding.id, kind: "audit_finding", included: true, knowledgeScope: "finding" },
        ],
      },
      messages,
      completion: { temperature: 0.7, ...selectedCompletion },
      invoke: (provider, input, options) => provider.generateText(input, options),
    });
    if (tracked.run.status !== "completed" || tracked.result === null) {
      if (tracked.error) throw tracked.error;
      throw new ProviderError({
        kind: tracked.run.status === "cancelled" ? "aborted" : "unknown",
        message: `Repair ${tracked.run.status}`,
        retryable: true,
      });
    }
    const revised = tracked.result.trim();
    if (!revised) throw new WorkflowConflictError("EMPTY_REPAIR", "Repair provider returned empty prose");
    const nextProse = selectedText === draft.prose
      ? revised
      : draft.prose.replace(selectedText, revised);

    return this.revisions.saveRevision(draft.chapter_id, {
      prose: nextProse,
      parentDraftId: draft.id,
      origin: "repair",
      runId: tracked.run.id,
      modelName: completion?.model || tracked.run.model || this.provider.name,
    });
  }
}
