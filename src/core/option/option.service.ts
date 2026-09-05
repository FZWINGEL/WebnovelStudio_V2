import type { Repositories } from "../../db/repositories/index.js";
import type { GenerationOption } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";
import { WorkflowConflictError } from "../../db/errors.js";

export interface FieldComparison {
  field: string;
  left: unknown;
  right: unknown;
  equal: boolean;
}

export class OptionService {
  private committer: AuthoritativeCommitService;

  constructor(private repos: Repositories) {
    this.committer = new AuthoritativeCommitService(repos);
  }

  list(projectId: string, stage: string, referenceId?: string | null, listing: "latest" | "all" = "latest") {
    return this.repos.options.listOptions(projectId, stage, referenceId, listing);
  }

  previousRuns(projectId: string, stage: string, referenceId?: string | null) {
    const all = this.repos.options.listAllOptions(projectId, stage, referenceId);
    const latest = this.repos.options.latestSourceRunId(projectId, stage, referenceId);
    const byRun = new Map<string, GenerationOption[]>();
    for (const option of all) {
      const runId = option.source_run_id || "none";
      const bucket = byRun.get(runId) ?? [];
      bucket.push(option);
      byRun.set(runId, bucket);
    }
    return [...byRun.entries()].map(([sourceRunId, options]) => ({
      sourceRunId,
      isLatest: sourceRunId === latest,
      options,
    }));
  }

  commit(optionId: string) {
    return this.committer.commitOption(optionId);
  }

  mergePreview(optionIds: string[]): { parents: GenerationOption[]; merged: Record<string, unknown>; contributedBy: Record<string, string> } {
    const parents = optionIds.map((id) => {
      const option = this.repos.options.getOption(id);
      if (!option) throw new WorkflowConflictError("OPTION_NOT_FOUND", `Option ${id} not found`);
      return option;
    });
    const merged: Record<string, unknown> = {};
    const contributedBy: Record<string, string> = {};
    for (const parent of parents) {
      for (const [key, value] of Object.entries(parent.payload)) {
        if (merged[key] == null || merged[key] === "") {
          merged[key] = value;
          contributedBy[key] = parent.id;
        }
      }
    }
    return { parents, merged, contributedBy };
  }

  saveEdited(parentId: string, updates: { title?: string; summary?: string; payload?: Record<string, unknown> }) {
    const parent = this.repos.options.getOption(parentId);
    if (!parent) throw new WorkflowConflictError("OPTION_NOT_FOUND", `Option ${parentId} not found`);
    const payload = { ...parent.payload, ...(updates.payload || {}) };
    const title = updates.title || String(payload.title || payload.name || parent.title);
    const summary = updates.summary ?? parent.summary ?? "";
    const [saved] = this.repos.options.saveOptions(
      parent.project_id,
      parent.stage,
      [{ title, summary, payload, parent_option_ids: [parent.id] }],
      parent.reference_id,
    );
    return saved;
  }

  saveMerged(optionIds: string[]) {
    const preview = this.mergePreview(optionIds);
    const first = preview.parents[0];
    if (!first) throw new WorkflowConflictError("OPTION_NOT_FOUND", "Merge requires at least one option");
    const title = String(preview.merged.title || preview.merged.name || `Merged ${first.title}`);
    const summary = String(preview.merged.summary || preview.merged.description || first.summary || "");
    const [saved] = this.repos.options.saveOptions(
      first.project_id,
      first.stage,
      [{ title, summary, payload: preview.merged, parent_option_ids: optionIds }],
      first.reference_id,
    );
    return { option: saved, preview };
  }

  compare(leftId: string, rightId: string): FieldComparison[] {
    const left = this.repos.options.getOption(leftId);
    const right = this.repos.options.getOption(rightId);
    if (!left || !right) throw new WorkflowConflictError("OPTION_NOT_FOUND", "Both options are required");
    const keys = new Set([...Object.keys(left.payload), ...Object.keys(right.payload)]);
    return [...keys].sort().map((field) => ({
      field,
      left: left.payload[field],
      right: right.payload[field],
      equal: JSON.stringify(left.payload[field]) === JSON.stringify(right.payload[field]),
    }));
  }
}
