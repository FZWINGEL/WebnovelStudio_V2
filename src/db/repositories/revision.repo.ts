import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { AuthoritativeRevision, RevisionTargetType } from "../../core/models/revision.types.js";

export type PointerTable = "story_arcs" | "canon_entities" | "termbase" | "plot_threads" | "chapters";

const POINTER_SQL: Record<PointerTable, { select: string; update: string }> = {
  story_arcs: {
    select: "SELECT active_revision_id FROM story_arcs WHERE id = ?",
    update: "UPDATE story_arcs SET active_revision_id = ? WHERE id = ?",
  },
  canon_entities: {
    select: "SELECT active_revision_id FROM canon_entities WHERE id = ?",
    update: "UPDATE canon_entities SET active_revision_id = ? WHERE id = ?",
  },
  termbase: {
    select: "SELECT active_revision_id FROM termbase WHERE id = ?",
    update: "UPDATE termbase SET active_revision_id = ? WHERE id = ?",
  },
  plot_threads: {
    select: "SELECT active_revision_id FROM plot_threads WHERE id = ?",
    update: "UPDATE plot_threads SET active_revision_id = ? WHERE id = ?",
  },
  chapters: {
    select: "SELECT active_plan_revision_id AS active_revision_id FROM chapters WHERE id = ?",
    update: "UPDATE chapters SET active_plan_revision_id = ? WHERE id = ?",
  },
};

export interface CreateRevisionInput {
  project_id: string;
  target_type: RevisionTargetType;
  target_id: string;
  payload: Record<string, unknown>;
  parent_revision_id?: string | null;
  source_option_id?: string | null;
  source_proposal_id?: string | null;
  id?: string;
}

export class RevisionRepository {
  private transactionDepth = 0;
  private savepointCounter = 0;

  constructor(private db: DatabaseSync) {}

  /**
   * Run an authoritative write as one SQLite transaction. Nested callers use
   * savepoints so a service can safely compose commit operations without
   * committing half of an authority update.
   */
  withTransaction<T>(fn: () => T): T {
    const nested = this.transactionDepth > 0;
    const savepoint = `authority_sp_${++this.savepointCounter}`;
    this.transactionDepth += 1;
    try {
      if (nested) this.db.exec(`SAVEPOINT ${savepoint}`);
      else this.db.exec("BEGIN IMMEDIATE");
      const result = fn();
      if (nested) this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      else this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        if (nested) {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
        } else {
          this.db.exec("ROLLBACK");
        }
      } finally {
        throw error;
      }
    } finally {
      this.transactionDepth -= 1;
    }
  }

  append(input: CreateRevisionInput): AuthoritativeRevision {
    const id = input.id || uuidv4();
    this.db.prepare(`
      INSERT INTO authoritative_revisions (
        id, project_id, target_type, target_id, parent_revision_id,
        payload, source_option_id, source_proposal_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.project_id,
      input.target_type,
      input.target_id,
      input.parent_revision_id ?? null,
      JSON.stringify(input.payload),
      input.source_option_id ?? null,
      input.source_proposal_id ?? null,
    );
    return this.getRevision(id)!;
  }

  getRevision(id: string): AuthoritativeRevision | null {
    const row = this.db.prepare("SELECT * FROM authoritative_revisions WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return this.format(row);
  }

  listForTarget(targetType: RevisionTargetType, targetId: string): AuthoritativeRevision[] {
    const rows = this.db.prepare(
      `SELECT * FROM authoritative_revisions
       WHERE target_type = ? AND target_id = ?
       ORDER BY created_at ASC`,
    ).all(targetType, targetId) as Record<string, unknown>[];
    return rows.map((row) => this.format(row));
  }

  getActiveForTarget(
    table: PointerTable,
    targetId: string,
  ): AuthoritativeRevision | null {
    const sql = POINTER_SQL[table].select;
    const row = this.db.prepare(sql).get(targetId) as { active_revision_id?: string | null } | undefined;
    if (!row?.active_revision_id) return null;
    return this.getRevision(row.active_revision_id);
  }

  setActivePointer(table: PointerTable, targetId: string, revisionId: string | null): void {
    this.db.prepare(POINTER_SQL[table].update).run(revisionId, targetId);
  }

  private format(row: Record<string, unknown>): AuthoritativeRevision {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      target_type: row.target_type as RevisionTargetType,
      target_id: String(row.target_id),
      parent_revision_id: row.parent_revision_id ? String(row.parent_revision_id) : null,
      payload: JSON.parse(String(row.payload || "{}")) as Record<string, unknown>,
      source_option_id: row.source_option_id ? String(row.source_option_id) : null,
      source_proposal_id: row.source_proposal_id ? String(row.source_proposal_id) : null,
      created_at: String(row.created_at),
    };
  }
}
