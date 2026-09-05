import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { CanonEntity, CanonEntityInput, CanonEntityCategory } from "../../core/models/index.js";

export class CanonRepository {
  constructor(private db: DatabaseSync) {}

  createEntity(entity: CanonEntityInput & { project_id: string }): CanonEntity {
    const id = entity.id || uuidv4();
    const stmt = this.db.prepare(`
      INSERT INTO canon_entities (
        id, project_id, category, name, aliases, pinyin, power_level, power_rank,
        role, personality_traits, voice_description, secrets, goals, status,
        attributes, introduced_in_chapter
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      entity.project_id,
      entity.category,
      entity.name,
      JSON.stringify(entity.aliases || []),
      entity.pinyin || null,
      entity.power_level || null,
      entity.power_rank || 0,
      entity.role || null,
      JSON.stringify(entity.personality_traits || []),
      entity.voice_description || null,
      JSON.stringify(entity.secrets || []),
      JSON.stringify(entity.goals || []),
      entity.status || "alive",
      JSON.stringify(entity.attributes || {}),
      entity.introduced_in_chapter || null
    );

    return this.getEntity(id)!;
  }

  getEntity(id: string): CanonEntity | null {
    const stmt = this.db.prepare("SELECT * FROM canon_entities WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatEntityRow(row);
  }

  getEntityByName(projectId: string, name: string): CanonEntity | null {
    const stmt = this.db.prepare("SELECT * FROM canon_entities WHERE project_id = ? AND name = ? COLLATE NOCASE AND retired_at IS NULL");
    const row = stmt.get(projectId, name) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatEntityRow(row);
  }

  listEntities(projectId: string, category?: CanonEntityCategory): CanonEntity[] {
    let stmt;
    let rows: Record<string, unknown>[];

    if (category) {
      stmt = this.db.prepare("SELECT * FROM canon_entities WHERE project_id = ? AND category = ? AND retired_at IS NULL ORDER BY power_rank DESC, name ASC");
      rows = stmt.all(projectId, category) as Record<string, unknown>[];
    } else {
      stmt = this.db.prepare("SELECT * FROM canon_entities WHERE project_id = ? AND retired_at IS NULL ORDER BY category ASC, power_rank DESC, name ASC");
      rows = stmt.all(projectId) as Record<string, unknown>[];
    }

    return rows.map((r) => this.formatEntityRow(r));
  }

  getEntitiesByIds(ids: string[]): CanonEntity[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const stmt = this.db.prepare(`SELECT * FROM canon_entities WHERE id IN (${placeholders})`);
    const rows = stmt.all(...ids) as Record<string, unknown>[];
    return rows.map((r) => this.formatEntityRow(r));
  }

  updateEntity(id: string, updates: Partial<CanonEntityInput>): CanonEntity | null {
    const existing = this.getEntity(id);
    if (!existing) return null;

    const merged = { ...existing, ...updates };
    const stmt = this.db.prepare(`
      UPDATE canon_entities
      SET category = ?, name = ?, aliases = ?, pinyin = ?, power_level = ?, power_rank = ?,
          role = ?, personality_traits = ?, voice_description = ?, secrets = ?, goals = ?,
          status = ?, attributes = ?, introduced_in_chapter = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    stmt.run(
      merged.category,
      merged.name,
      JSON.stringify(merged.aliases || []),
      merged.pinyin || null,
      merged.power_level || null,
      merged.power_rank || 0,
      merged.role || null,
      JSON.stringify(merged.personality_traits || []),
      merged.voice_description || null,
      JSON.stringify(merged.secrets || []),
      JSON.stringify(merged.goals || []),
      merged.status || "alive",
      JSON.stringify(merged.attributes || {}),
      merged.introduced_in_chapter || null,
      id
    );

    return this.getEntity(id);
  }

  retireEntity(id: string): void {
    this.db.prepare(
      "UPDATE canon_entities SET retired_at = CURRENT_TIMESTAMP, active_revision_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    ).run(id);
  }

  deleteEntity(id: string): void {
    this.retireEntity(id);
  }

  private formatEntityRow(row: Record<string, unknown>): CanonEntity {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      category: row.category as CanonEntityCategory,
      name: String(row.name),
      aliases: JSON.parse(String(row.aliases || "[]")),
      pinyin: row.pinyin ? String(row.pinyin) : null,
      power_level: row.power_level ? String(row.power_level) : null,
      power_rank: Number(row.power_rank || 0),
      role: row.role ? String(row.role) : null,
      personality_traits: JSON.parse(String(row.personality_traits || "[]")),
      voice_description: row.voice_description ? String(row.voice_description) : null,
      secrets: JSON.parse(String(row.secrets || "[]")),
      goals: JSON.parse(String(row.goals || "[]")),
      status: (row.status as "alive" | "dead" | "unknown" | "sealed") || "alive",
      attributes: JSON.parse(String(row.attributes || "{}")),
      introduced_in_chapter: row.introduced_in_chapter ? Number(row.introduced_in_chapter) : null,
      active_revision_id: row.active_revision_id ? String(row.active_revision_id) : null,
      retired_at: row.retired_at ? String(row.retired_at) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }
}
