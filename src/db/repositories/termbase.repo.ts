import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { TermbaseEntry, TermbaseEntryInput, TermCategory } from "../../core/models/index.js";

export class TermbaseRepository {
  constructor(private db: DatabaseSync) {}

  createTerm(term: TermbaseEntryInput & { project_id: string }): TermbaseEntry {
    const id = term.id || uuidv4();
    const stmt = this.db.prepare(`
      INSERT INTO termbase (
        id, project_id, concept_id, category, source_term, english_translation,
        pinyin, forbidden_substitutions, required_context_note, is_locked
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      term.project_id,
      term.concept_id,
      term.category,
      term.source_term || null,
      term.english_translation,
      term.pinyin || null,
      JSON.stringify(term.forbidden_substitutions || []),
      term.required_context_note || null,
      term.is_locked !== false ? 1 : 0
    );

    return this.getTerm(id)!;
  }

  getTerm(id: string): TermbaseEntry | null {
    const stmt = this.db.prepare("SELECT * FROM termbase WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatTermRow(row);
  }

  getTermByConcept(projectId: string, conceptId: string): TermbaseEntry | null {
    const stmt = this.db.prepare("SELECT * FROM termbase WHERE project_id = ? AND concept_id = ? AND retired_at IS NULL");
    const row = stmt.get(projectId, conceptId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatTermRow(row);
  }

  listTerms(projectId: string, category?: TermCategory): TermbaseEntry[] {
    let stmt;
    let rows: Record<string, unknown>[];

    if (category) {
      stmt = this.db.prepare("SELECT * FROM termbase WHERE project_id = ? AND category = ? AND retired_at IS NULL ORDER BY english_translation ASC");
      rows = stmt.all(projectId, category) as Record<string, unknown>[];
    } else {
      stmt = this.db.prepare("SELECT * FROM termbase WHERE project_id = ? AND retired_at IS NULL ORDER BY category ASC, english_translation ASC");
      rows = stmt.all(projectId) as Record<string, unknown>[];
    }

    return rows.map((r) => this.formatTermRow(r));
  }

  updateTerm(id: string, updates: Partial<TermbaseEntryInput>): TermbaseEntry | null {
    const existing = this.getTerm(id);
    if (!existing) return null;

    const merged = { ...existing, ...updates };
    const stmt = this.db.prepare(`
      UPDATE termbase
      SET concept_id = ?, category = ?, source_term = ?, english_translation = ?,
          pinyin = ?, forbidden_substitutions = ?, required_context_note = ?, is_locked = ?
      WHERE id = ?
    `);

    stmt.run(
      merged.concept_id,
      merged.category,
      merged.source_term || null,
      merged.english_translation,
      merged.pinyin || null,
      JSON.stringify(merged.forbidden_substitutions || []),
      merged.required_context_note || null,
      merged.is_locked ? 1 : 0,
      id
    );

    return this.getTerm(id);
  }

  retireTerm(id: string): void {
    this.db.prepare("UPDATE termbase SET retired_at = CURRENT_TIMESTAMP, active_revision_id = NULL WHERE id = ?").run(id);
  }

  deleteTerm(id: string): void {
    this.retireTerm(id);
  }

  private formatTermRow(row: Record<string, unknown>): TermbaseEntry {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      concept_id: String(row.concept_id),
      category: row.category as TermCategory,
      source_term: row.source_term ? String(row.source_term) : null,
      english_translation: String(row.english_translation),
      pinyin: row.pinyin ? String(row.pinyin) : null,
      forbidden_substitutions: JSON.parse(String(row.forbidden_substitutions || "[]")),
      required_context_note: row.required_context_note ? String(row.required_context_note) : null,
      is_locked: Boolean(row.is_locked),
      active_revision_id: row.active_revision_id ? String(row.active_revision_id) : null,
      retired_at: row.retired_at ? String(row.retired_at) : null,
      created_at: String(row.created_at),
    };
  }
}
