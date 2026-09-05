import { hashContent } from "../../db/repositories/draft.repo.js";
import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { ChapterDraft } from "../models/index.js";
import { DraftRevisionService } from "../draft/draft-revision.service.js";

export class ApprovalService {
  private revisions: DraftRevisionService;

  constructor(private repos: Repositories) {
    this.revisions = new DraftRevisionService(repos);
  }

  currentFingerprint(chapterId: string, prose: string): { inputHash: string; proseHash: string; canonHash: string; termHash: string } {
    const chapter = this.repos.chapters.getChapter(chapterId)!;
    const canonHash = hashContent(
      this.repos.canon.listEntities(chapter.project_id).map((e) => e.active_revision_id || "").sort().join(","),
    );
    const termHash = hashContent(
      this.repos.termbase.listTerms(chapter.project_id).map((t) => t.active_revision_id || "").sort().join(","),
    );
    const proseHash = hashContent(prose);
    return {
      proseHash,
      canonHash,
      termHash,
      inputHash: hashContent([chapter.active_plan_revision_id || "", canonHash, termHash, "l1-v1", proseHash].join("|")),
    };
  }

  approveDraft(draftId: string, expectedRevision?: string, waiverIds: string[] = []): ChapterDraft {
    const draft = this.revisions.assertApprovable(draftId);
    if (expectedRevision && expectedRevision !== draft.id) {
      throw new WorkflowConflictError("STALE_REVISION", "Approval targeted a different draft revision");
    }
    const l1 = this.repos.audits.latestL1(draft.id);
    if (!l1) throw new WorkflowConflictError("UNAUDITED", "Draft has no current L1 audit");
    const fp = this.currentFingerprint(draft.chapter_id, draft.prose);
    if (l1.input_hash !== fp.inputHash || l1.prose_hash !== fp.proseHash) {
      throw new WorkflowConflictError("STALE_AUDIT", "L1 audit is stale relative to current draft/inputs");
    }
    const findings = this.repos.audits.listFindings(l1.id);
    const blockers = findings.filter((f) => f.severity === "blocker");
    for (const blocker of blockers) {
      const waivers = this.repos.audits.listWaivers(blocker.id);
      const waived = waivers.some((w) => waiverIds.includes(w.id) || w.rationale.length > 0);
      if (!waived) {
        throw new WorkflowConflictError("HARD_FINDING", `Unwaived blocker: ${blocker.message}`);
      }
    }
    this.repos.chapters.approveDraft(draft.id);
    return this.repos.chapters.getDraft(draft.id)!;
  }
}
