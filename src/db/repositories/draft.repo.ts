import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { ChapterDraft, ChapterDraftInput } from "../../core/models/index.js";
import type { RunStatus } from "../../core/models/workflow.types.js";

export type DraftOrigin = "generated" | "hand_edited" | "repair" | "beat_replacement";

export interface ContextReceipt {
  id: string;
  project_id: string;
  chapter_id: string;
  plan_revision_id: string | null;
  canon_revision_set_hash: string | null;
  termbase_revision_set_hash: string | null;
  sources_json: unknown[];
  system_message: string;
  user_message: string;
  provider_options: Record<string, unknown>;
  created_at: string;
}

export interface GenerationRun {
  id: string;
  project_id: string;
  stage: string;
  reference_id: string | null;
  context_receipt_id: string | null;
  resumed_from_run_id: string | null;
  frozen_request: Record<string, unknown>;
  status: RunStatus;
  provider: string | null;
  model: string | null;
  options: Record<string, unknown>;
  token_usage: Record<string, unknown> | null;
  error: string | null;
  cancel_requested_at: string | null;
  created_at: string;
  completed_at: string | null;
}

export function hashContent(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export class DraftRepository {
  constructor(private db: DatabaseSync) {}

  createDraft(draft: ChapterDraftInput & {
    parent_draft_id?: string | null;
    origin?: DraftOrigin;
    run_id?: string | null;
    is_partial?: boolean;
  }): ChapterDraft {
    const id = draft.id || uuidv4();
    let version = draft.version;
    if (!version) {
      const vRow = this.db.prepare("SELECT MAX(version) as max_v FROM chapter_drafts WHERE chapter_id = ?")
        .get(draft.chapter_id) as { max_v: number | null } | undefined;
      version = (vRow?.max_v || 0) + 1;
    }
    const contentHash = hashContent(draft.prose);
    this.db.prepare(`
      INSERT INTO chapter_drafts (
        id, chapter_id, version, prose, word_count, model_name,
        temperature, generation_time_ms, audit_summary, is_approved,
        parent_draft_id, content_hash, origin, run_id, is_partial
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      draft.chapter_id,
      version,
      draft.prose,
      draft.word_count || 0,
      draft.model_name,
      draft.temperature || 0.7,
      draft.generation_time_ms || 0,
      draft.audit_summary ? JSON.stringify(draft.audit_summary) : null,
      draft.is_approved ? 1 : 0,
      draft.parent_draft_id ?? null,
      contentHash,
      draft.origin || "generated",
      draft.run_id ?? null,
      draft.is_partial ? 1 : 0,
    );
    return this.getDraft(id)!;
  }

  getDraft(id: string): ChapterDraft | null {
    const row = this.db.prepare("SELECT * FROM chapter_drafts WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatDraft(row);
  }

  listDraftsForChapter(chapterId: string): ChapterDraft[] {
    const rows = this.db.prepare("SELECT * FROM chapter_drafts WHERE chapter_id = ? ORDER BY version DESC")
      .all(chapterId) as Record<string, unknown>[];
    return rows.map((row) => this.formatDraft(row));
  }

  saveWorkingProse(chapterId: string, prose: string, basedOnDraftId?: string | null): void {
    this.db.prepare(`
      UPDATE chapters
      SET working_prose = ?, working_prose_updated_at = CURRENT_TIMESTAMP,
          working_prose_based_on_draft_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(prose, basedOnDraftId ?? null, chapterId);
  }

  getWorkingProse(chapterId: string): { prose: string | null; updated_at: string | null; based_on_draft_id: string | null } {
    const row = this.db.prepare(
      "SELECT working_prose, working_prose_updated_at, working_prose_based_on_draft_id FROM chapters WHERE id = ?",
    ).get(chapterId) as {
      working_prose: string | null;
      working_prose_updated_at: string | null;
      working_prose_based_on_draft_id: string | null;
    } | undefined;
    return {
      prose: row?.working_prose ?? null,
      updated_at: row?.working_prose_updated_at ?? null,
      based_on_draft_id: row?.working_prose_based_on_draft_id ?? null,
    };
  }

  clearDraftAudit(draftId: string): void {
    this.db.prepare("UPDATE chapter_drafts SET audit_summary = NULL WHERE id = ?").run(draftId);
  }

  private formatDraft(row: Record<string, unknown>): ChapterDraft {
    return {
      id: String(row.id),
      chapter_id: String(row.chapter_id),
      version: Number(row.version),
      prose: String(row.prose),
      word_count: Number(row.word_count || 0),
      model_name: String(row.model_name),
      temperature: Number(row.temperature || 0.7),
      generation_time_ms: Number(row.generation_time_ms || 0),
      audit_summary: row.audit_summary ? JSON.parse(String(row.audit_summary)) : null,
      is_approved: Boolean(row.is_approved),
      parent_draft_id: row.parent_draft_id ? String(row.parent_draft_id) : null,
      content_hash: row.content_hash ? String(row.content_hash) : null,
      origin: (row.origin as ChapterDraft["origin"]) || "generated",
      run_id: row.run_id ? String(row.run_id) : null,
      is_partial: Boolean(row.is_partial),
      created_at: String(row.created_at),
    };
  }
}

export class RunRepository {
  constructor(private db: DatabaseSync) {}

  createRun(input: {
    id?: string;
    project_id: string;
    stage: string;
    reference_id?: string | null;
    context_receipt_id?: string | null;
    resumed_from_run_id?: string | null;
    frozen_request?: Record<string, unknown>;
    provider?: string | null;
    model?: string | null;
    options?: Record<string, unknown>;
    status?: RunStatus;
  }): GenerationRun {
    const id = input.id || uuidv4();
    this.db.prepare(`
      INSERT INTO generation_runs (
        id, project_id, stage, reference_id, context_receipt_id, resumed_from_run_id,
        frozen_request, status, provider, model, options
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.project_id,
      input.stage,
      input.reference_id ?? null,
      input.context_receipt_id ?? null,
      input.resumed_from_run_id ?? null,
      JSON.stringify(input.frozen_request || {}),
      input.status || "queued",
      input.provider ?? null,
      input.model ?? null,
      JSON.stringify(input.options || {}),
    );
    return this.getRun(id)!;
  }

  getRun(id: string): GenerationRun | null {
    const row = this.db.prepare("SELECT * FROM generation_runs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatRun(row);
  }

  latestForReference(referenceId: string): GenerationRun | null {
    const row = this.db.prepare(
      "SELECT * FROM generation_runs WHERE reference_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    ).get(referenceId) as Record<string, unknown> | undefined;
    return row ? this.formatRun(row) : null;
  }

  listForReference(referenceId: string): GenerationRun[] {
    const rows = this.db.prepare(
      "SELECT * FROM generation_runs WHERE reference_id = ? ORDER BY created_at DESC, rowid DESC",
    ).all(referenceId) as Record<string, unknown>[];
    return rows.map((row) => this.formatRun(row));
  }

  listForProject(projectId: string): GenerationRun[] {
    const rows = this.db.prepare(
      "SELECT * FROM generation_runs WHERE project_id = ? ORDER BY created_at DESC, rowid DESC",
    ).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.formatRun(row));
  }

  updateStatus(id: string, status: RunStatus, extra?: { error?: string | null; completed?: boolean }): GenerationRun | null {
    const run = this.getRun(id);
    if (!run) return null;
    if (run.cancel_requested_at && (status === "completed")) {
      status = "cancelled";
    }
    this.db.prepare(`
      UPDATE generation_runs
      SET status = ?, error = ?, completed_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE completed_at END
      WHERE id = ?
    `).run(status, extra?.error ?? run.error, extra?.completed || ["completed", "failed", "cancelled", "interrupted"].includes(status) ? 1 : 0, id);
    return this.getRun(id);
  }

  requestCancel(id: string): GenerationRun | null {
    // A late Stop request must never rewrite terminal history. The provider
    // abort is best effort, so the database status is the authority for the
    // finalization race and only queued/running rows may be cancelled.
    this.db.prepare(`
      UPDATE generation_runs
      SET cancel_requested_at = CURRENT_TIMESTAMP,
          status = 'cancelled',
          completed_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND cancel_requested_at IS NULL
        AND status IN ('queued', 'running')
    `).run(id);
    return this.getRun(id);
  }

  updateRunDetails(id: string, input: {
    context_receipt_id?: string | null;
    frozen_request?: Record<string, unknown>;
    provider?: string | null;
    model?: string | null;
    options?: Record<string, unknown>;
  }): GenerationRun | null {
    const current = this.getRun(id);
    if (!current) return null;
    this.db.prepare(`
      UPDATE generation_runs
      SET context_receipt_id = ?,
          frozen_request = ?,
          provider = ?,
          model = ?,
          options = ?
      WHERE id = ?
    `).run(
      input.context_receipt_id ?? current.context_receipt_id,
      JSON.stringify(input.frozen_request ?? current.frozen_request),
      input.provider ?? current.provider,
      input.model ?? current.model,
      JSON.stringify(input.options ?? current.options),
      id,
    );
    return this.getRun(id);
  }

  findReplacementRun(originalRunId: string): GenerationRun | null {
    const row = this.db.prepare(
      "SELECT * FROM generation_runs WHERE resumed_from_run_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 1",
    ).get(originalRunId) as Record<string, unknown> | undefined;
    return row ? this.formatRun(row) : null;
  }

  sweepOrphans(): number {
    const result = this.db.prepare(
      "UPDATE generation_runs SET status = 'interrupted', completed_at = CURRENT_TIMESTAMP WHERE status IN ('queued', 'running')",
    ).run();
    return Number(result.changes || 0);
  }

  createReceipt(input: Omit<ContextReceipt, "created_at"> & { created_at?: string }): ContextReceipt {
    this.db.prepare(`
      INSERT INTO context_receipts (
        id, project_id, chapter_id, plan_revision_id, canon_revision_set_hash,
        termbase_revision_set_hash, sources_json, system_message, user_message, provider_options
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id,
      input.project_id,
      input.chapter_id,
      input.plan_revision_id,
      input.canon_revision_set_hash,
      input.termbase_revision_set_hash,
      JSON.stringify(input.sources_json),
      input.system_message,
      input.user_message,
      JSON.stringify(input.provider_options),
    );
    return this.getReceipt(input.id)!;
  }

  getReceipt(id: string): ContextReceipt | null {
    const row = this.db.prepare("SELECT * FROM context_receipts WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      chapter_id: String(row.chapter_id),
      plan_revision_id: row.plan_revision_id ? String(row.plan_revision_id) : null,
      canon_revision_set_hash: row.canon_revision_set_hash ? String(row.canon_revision_set_hash) : null,
      termbase_revision_set_hash: row.termbase_revision_set_hash ? String(row.termbase_revision_set_hash) : null,
      sources_json: JSON.parse(String(row.sources_json || "[]")),
      system_message: String(row.system_message),
      user_message: String(row.user_message),
      provider_options: JSON.parse(String(row.provider_options || "{}")),
      created_at: String(row.created_at),
    };
  }

  private formatRun(row: Record<string, unknown>): GenerationRun {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      stage: String(row.stage),
      reference_id: row.reference_id ? String(row.reference_id) : null,
      context_receipt_id: row.context_receipt_id ? String(row.context_receipt_id) : null,
      resumed_from_run_id: row.resumed_from_run_id ? String(row.resumed_from_run_id) : null,
      frozen_request: JSON.parse(String(row.frozen_request || "{}")),
      status: row.status as RunStatus,
      provider: row.provider ? String(row.provider) : null,
      model: row.model ? String(row.model) : null,
      options: JSON.parse(String(row.options || "{}")),
      token_usage: row.token_usage ? JSON.parse(String(row.token_usage)) : null,
      error: row.error ? String(row.error) : null,
      cancel_requested_at: row.cancel_requested_at ? String(row.cancel_requested_at) : null,
      created_at: String(row.created_at),
      completed_at: row.completed_at ? String(row.completed_at) : null,
    };
  }
}
