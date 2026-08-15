import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { GenerationOption } from "../../core/models/index.js";

export class OptionRepository {
  constructor(private db: DatabaseSync) {}

  saveOptions(
    projectId: string,
    stage: "premise" | "character" | "world_rule" | "outline" | "beats" | "draft",
    options: Array<{ title: string; summary?: string | null; payload: Record<string, unknown> }>,
    referenceId?: string | null
  ): GenerationOption[] {
    const saved: GenerationOption[] = [];

    for (let i = 0; i < options.length; i++) {
      const opt = options[i];
      const id = uuidv4();
      const stmt = this.db.prepare(`
        INSERT INTO generation_options (id, project_id, stage, reference_id, option_index, title, summary, payload, is_selected)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `);

      stmt.run(
        id,
        projectId,
        stage,
        referenceId || null,
        i,
        opt.title,
        opt.summary || null,
        JSON.stringify(opt.payload)
      );

      saved.push(this.getOption(id)!);
    }

    return saved;
  }

  getOption(id: string): GenerationOption | null {
    const stmt = this.db.prepare("SELECT * FROM generation_options WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatOptionRow(row);
  }

  listOptions(projectId: string, stage: string, referenceId?: string | null): GenerationOption[] {
    let stmt;
    let rows: Record<string, unknown>[];

    if (referenceId) {
      stmt = this.db.prepare("SELECT * FROM generation_options WHERE project_id = ? AND stage = ? AND reference_id = ? ORDER BY option_index ASC");
      rows = stmt.all(projectId, stage, referenceId) as Record<string, unknown>[];
    } else {
      stmt = this.db.prepare("SELECT * FROM generation_options WHERE project_id = ? AND stage = ? ORDER BY option_index ASC");
      rows = stmt.all(projectId, stage) as Record<string, unknown>[];
    }

    return rows.map((r) => this.formatOptionRow(r));
  }

  selectOption(id: string): GenerationOption | null {
    const opt = this.getOption(id);
    if (!opt) return null;

    // Reset others in same stage/reference
    if (opt.reference_id) {
      this.db.prepare("UPDATE generation_options SET is_selected = 0 WHERE project_id = ? AND stage = ? AND reference_id = ?")
        .run(opt.project_id, opt.stage, opt.reference_id);
    } else {
      this.db.prepare("UPDATE generation_options SET is_selected = 0 WHERE project_id = ? AND stage = ?")
        .run(opt.project_id, opt.stage);
    }

    this.db.prepare("UPDATE generation_options SET is_selected = 1 WHERE id = ?").run(id);
    return this.getOption(id);
  }

  clearOptions(projectId: string, stage: string, referenceId?: string | null): void {
    if (referenceId) {
      this.db.prepare("DELETE FROM generation_options WHERE project_id = ? AND stage = ? AND reference_id = ?")
        .run(projectId, stage, referenceId);
    } else {
      this.db.prepare("DELETE FROM generation_options WHERE project_id = ? AND stage = ?")
        .run(projectId, stage);
    }
  }

  private formatOptionRow(row: Record<string, unknown>): GenerationOption {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      stage: row.stage as "premise" | "character" | "world_rule" | "outline" | "beats" | "draft",
      reference_id: row.reference_id ? String(row.reference_id) : null,
      option_index: Number(row.option_index),
      title: String(row.title),
      summary: row.summary ? String(row.summary) : null,
      payload: JSON.parse(String(row.payload || "{}")),
      is_selected: Boolean(row.is_selected),
      created_at: String(row.created_at),
    };
  }
}
