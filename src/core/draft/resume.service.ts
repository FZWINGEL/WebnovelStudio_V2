import type { Repositories } from "../../db/repositories/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { GenerationRun } from "../../db/repositories/draft.repo.js";

export class ResumeService {
  constructor(private repos: Repositories) {}

  interruptOrphans(): number {
    return this.repos.runs.sweepOrphans();
  }

  createResumeRun(runId: string): GenerationRun {
    const original = this.repos.runs.getRun(runId);
    if (!original) throw new WorkflowConflictError("RUN_NOT_FOUND", `Run ${runId} not found`);
    const replacement = this.repos.runs.findReplacementRun(original.id);
    if (replacement) return replacement;
    if (original.status === "completed") {
      throw new WorkflowConflictError("RUN_NOT_RESUMABLE", "Completed runs cannot be resumed");
    }
    if (!original.context_receipt_id) {
      throw new WorkflowConflictError("RUN_MISSING_RECEIPT", "Run has no frozen context receipt to resume");
    }
    if (original.status === "running" || original.status === "queued") {
      this.repos.runs.updateStatus(original.id, "interrupted", { completed: true });
    }
    return this.repos.runs.createRun({
      project_id: original.project_id,
      stage: original.stage,
      reference_id: original.reference_id,
      context_receipt_id: original.context_receipt_id,
      resumed_from_run_id: original.id,
      frozen_request: original.frozen_request,
      provider: original.provider,
      model: original.model,
      options: original.options,
      status: "queued",
    });
  }
}
