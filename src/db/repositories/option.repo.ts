import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { GenerationOption } from "../../core/models/index.js";

export type OptionListing = "latest" | "all";

export class OptionRepository {
  constructor(private db: DatabaseSync) {}

  saveOptions(
    projectId: string,
    stage: GenerationOption["stage"],
    options: Array<{ title: string; summary?: string | null; payload: Record<string, unknown>; parent_option_ids?: string[] }>,
    referenceId?: string | null,
    sourceRunId?: string,
  ): GenerationOption[] {
    const runId = sourceRunId || uuidv4();
    this.supersedeActiveUncommitted(projectId, stage, referenceId, runId);
    const saved: GenerationOption[] = [];

    for (let i = 0; i < options.length; i++) {
      const opt = options[i];
      const id = uuidv4();
      this.db.prepare(`
        INSERT INTO generation_options (
          id, project_id, stage, reference_id, option_index, title, summary, payload, is_selected, source_run_id,
          status, parent_option_ids
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?)
      `).run(
        id,
        projectId,
        stage,
        referenceId || null,
        i,
        opt.title,
        opt.summary || null,
        JSON.stringify(opt.payload),
        runId,
        JSON.stringify(opt.parent_option_ids || []),
      );
      saved.push(this.getOption(id)!);
    }

    return saved;
  }

  getOption(id: string): GenerationOption | null {
    const row = this.db.prepare("SELECT * FROM generation_options WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return this.formatOptionRow(row);
  }

  latestSourceRunId(projectId: string, stage: string, referenceId?: string | null): string | null {
    let row: { source_run_id: string | null } | undefined;
    if (referenceId) {
      row = this.db.prepare(
        `SELECT source_run_id FROM generation_options
         WHERE project_id = ? AND stage = ? AND reference_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      ).get(projectId, stage, referenceId) as { source_run_id: string | null } | undefined;
    } else {
      row = this.db.prepare(
        `SELECT source_run_id FROM generation_options
         WHERE project_id = ? AND stage = ?
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      ).get(projectId, stage) as { source_run_id: string | null } | undefined;
    }
    return row?.source_run_id ?? null;
  }

  listOptions(
    projectId: string,
    stage: string,
    referenceId?: string | null,
    listing: OptionListing = "latest",
  ): GenerationOption[] {
    if (listing === "all") {
      return this.listAllOptions(projectId, stage, referenceId);
    }
    const runId = this.latestSourceRunId(projectId, stage, referenceId);
    if (!runId) {
      return this.listAllOptions(projectId, stage, referenceId).filter((opt) => !opt.source_run_id);
    }
    return this.listOptionsByRun(projectId, stage, runId, referenceId);
  }

  listOptionsByRun(
    projectId: string,
    stage: string,
    sourceRunId: string,
    referenceId?: string | null,
  ): GenerationOption[] {
    let rows: Record<string, unknown>[];
    if (referenceId) {
      rows = this.db.prepare(
        `SELECT * FROM generation_options
         WHERE project_id = ? AND stage = ? AND reference_id = ? AND source_run_id = ?
         ORDER BY option_index ASC`,
      ).all(projectId, stage, referenceId, sourceRunId) as Record<string, unknown>[];
    } else {
      rows = this.db.prepare(
        `SELECT * FROM generation_options
         WHERE project_id = ? AND stage = ? AND source_run_id = ?
         ORDER BY option_index ASC`,
      ).all(projectId, stage, sourceRunId) as Record<string, unknown>[];
    }
    return rows.map((row) => this.formatOptionRow(row));
  }

  listAllOptions(projectId: string, stage: string, referenceId?: string | null): GenerationOption[] {
    let rows: Record<string, unknown>[];
    if (referenceId) {
      rows = this.db.prepare(
        `SELECT * FROM generation_options
         WHERE project_id = ? AND stage = ? AND reference_id = ?
         ORDER BY created_at ASC, option_index ASC`,
      ).all(projectId, stage, referenceId) as Record<string, unknown>[];
    } else {
      rows = this.db.prepare(
        `SELECT * FROM generation_options
         WHERE project_id = ? AND stage = ?
         ORDER BY created_at ASC, option_index ASC`,
      ).all(projectId, stage) as Record<string, unknown>[];
    }
    return rows.map((row) => this.formatOptionRow(row));
  }

  selectOption(id: string): GenerationOption | null {
    const opt = this.getOption(id);
    if (!opt) return null;

    if (opt.reference_id) {
      this.db.prepare(
        "UPDATE generation_options SET is_selected = 0 WHERE project_id = ? AND stage = ? AND reference_id = ?",
      ).run(opt.project_id, opt.stage, opt.reference_id);
    } else {
      this.db.prepare(
        "UPDATE generation_options SET is_selected = 0 WHERE project_id = ? AND stage = ?",
      ).run(opt.project_id, opt.stage);
    }

    this.db.prepare("UPDATE generation_options SET is_selected = 1 WHERE id = ?").run(id);
    return this.getOption(id);
  }

  markCommitted(id: string): GenerationOption | null {
    this.db.prepare(
      "UPDATE generation_options SET status = 'committed', committed_at = CURRENT_TIMESTAMP, is_selected = 1 WHERE id = ?",
    ).run(id);
    return this.getOption(id);
  }

  supersedeActiveUncommitted(
    projectId: string,
    stage: string,
    referenceId?: string | null,
    exceptRunId?: string,
  ): number {
    let result;
    if (referenceId) {
      result = this.db.prepare(
        `UPDATE generation_options
         SET status = 'superseded'
         WHERE project_id = ? AND stage = ? AND reference_id = ?
           AND status = 'active'
           AND (source_run_id IS NULL OR source_run_id != ?)`,
      ).run(projectId, stage, referenceId, exceptRunId || "");
    } else {
      result = this.db.prepare(
        `UPDATE generation_options
         SET status = 'superseded'
         WHERE project_id = ? AND stage = ?
           AND status = 'active'
           AND (source_run_id IS NULL OR source_run_id != ?)`,
      ).run(projectId, stage, exceptRunId || "");
    }
    return Number(result.changes || 0);
  }

  private formatOptionRow(row: Record<string, unknown>): GenerationOption {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      stage: row.stage as "premise" | "character" | "world_rule" | "outline" | "beats" | "draft" | "term" | "plot_thread",
      reference_id: row.reference_id ? String(row.reference_id) : null,
      option_index: Number(row.option_index),
      title: String(row.title),
      summary: row.summary ? String(row.summary) : null,
      payload: JSON.parse(String(row.payload || "{}")),
      is_selected: Boolean(row.is_selected),
      source_run_id: row.source_run_id ? String(row.source_run_id) : null,
      status: (row.status ? String(row.status) : "active") as GenerationOption["status"],
      parent_option_ids: row.parent_option_ids ? JSON.parse(String(row.parent_option_ids)) : [],
      committed_at: row.committed_at ? String(row.committed_at) : null,
      comparison_json: row.comparison_json ? JSON.parse(String(row.comparison_json)) : null,
      created_at: String(row.created_at),
    };
  }
}
