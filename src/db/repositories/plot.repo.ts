import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { PlotThread, PlotThreadInput, StoryArc, StoryArcInput } from "../../core/models/index.js";

export class PlotRepository {
  constructor(private db: DatabaseSync) {}

  // --- Plot Threads ---
  createThread(thread: PlotThreadInput & { project_id: string }): PlotThread {
    const id = thread.id || uuidv4();
    const stmt = this.db.prepare(`
      INSERT INTO plot_threads (
        id, project_id, title, description, category, status,
        introduced_chapter, target_resolution_chapter, resolved_in_chapter, notes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      thread.project_id,
      thread.title,
      thread.description,
      thread.category || "main_plot",
      thread.status || "open",
      thread.introduced_chapter || 1,
      thread.target_resolution_chapter || null,
      thread.resolved_in_chapter || null,
      thread.notes || null
    );

    return this.getThread(id)!;
  }

  getThread(id: string): PlotThread | null {
    const stmt = this.db.prepare("SELECT * FROM plot_threads WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatThreadRow(row);
  }

  listThreads(projectId: string, status?: string): PlotThread[] {
    let stmt;
    let rows: Record<string, unknown>[];

    if (status) {
      stmt = this.db.prepare("SELECT * FROM plot_threads WHERE project_id = ? AND status = ? AND retired_at IS NULL ORDER BY introduced_chapter ASC");
      rows = stmt.all(projectId, status) as Record<string, unknown>[];
    } else {
      stmt = this.db.prepare("SELECT * FROM plot_threads WHERE project_id = ? AND retired_at IS NULL ORDER BY introduced_chapter ASC");
      rows = stmt.all(projectId) as Record<string, unknown>[];
    }

    return rows.map((r) => this.formatThreadRow(r));
  }

  getThreadsByIds(ids: string[]): PlotThread[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const stmt = this.db.prepare(`SELECT * FROM plot_threads WHERE id IN (${placeholders})`);
    const rows = stmt.all(...ids) as Record<string, unknown>[];
    return rows.map((r) => this.formatThreadRow(r));
  }

  updateThread(id: string, updates: Partial<PlotThreadInput>): PlotThread | null {
    const existing = this.getThread(id);
    if (!existing) return null;

    const merged = { ...existing, ...updates };
    const stmt = this.db.prepare(`
      UPDATE plot_threads
      SET title = ?, description = ?, category = ?, status = ?,
          introduced_chapter = ?, target_resolution_chapter = ?,
          resolved_in_chapter = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    stmt.run(
      merged.title,
      merged.description,
      merged.category,
      merged.status,
      merged.introduced_chapter,
      merged.target_resolution_chapter || null,
      merged.resolved_in_chapter || null,
      merged.notes || null,
      id
    );

    return this.getThread(id);
  }

  updateArc(id: string, updates: Partial<StoryArcInput>): StoryArc | null {
    const existing = this.getArc(id);
    if (!existing) return null;
    const merged = { ...existing, ...updates };
    this.db.prepare(`
      UPDATE story_arcs
      SET arc_number = ?, title = ?, summary = ?, goals = ?, start_chapter = ?, end_chapter = ?
      WHERE id = ?
    `).run(
      merged.arc_number,
      merged.title,
      merged.summary,
      JSON.stringify(merged.goals || []),
      merged.start_chapter,
      merged.end_chapter || null,
      id,
    );
    return this.getArc(id);
  }

  getArcByNumber(projectId: string, arcNumber: number): StoryArc | null {
    const row = this.db.prepare(
      "SELECT * FROM story_arcs WHERE project_id = ? AND arc_number = ? AND retired_at IS NULL",
    ).get(projectId, arcNumber) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatArcRow(row);
  }

  retireThread(id: string): void {
    this.db.prepare("UPDATE plot_threads SET retired_at = CURRENT_TIMESTAMP, active_revision_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
  }

  retireArc(id: string): void {
    this.db.prepare("UPDATE story_arcs SET retired_at = CURRENT_TIMESTAMP, active_revision_id = NULL WHERE id = ?").run(id);
  }

  deleteThread(id: string): void {
    this.retireThread(id);
  }

  deleteArc(id: string): void {
    this.retireArc(id);
  }

  // --- Story Arcs ---
  createArc(arc: StoryArcInput & { project_id: string }): StoryArc {
    const id = arc.id || uuidv4();
    const stmt = this.db.prepare(`
      INSERT INTO story_arcs (id, project_id, arc_number, title, summary, goals, start_chapter, end_chapter)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      arc.project_id,
      arc.arc_number,
      arc.title,
      arc.summary,
      JSON.stringify(arc.goals || []),
      arc.start_chapter,
      arc.end_chapter || null
    );

    return this.getArc(id)!;
  }

  getArc(id: string): StoryArc | null {
    const stmt = this.db.prepare("SELECT * FROM story_arcs WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatArcRow(row);
  }

  listArcs(projectId: string): StoryArc[] {
    const stmt = this.db.prepare("SELECT * FROM story_arcs WHERE project_id = ? AND retired_at IS NULL ORDER BY arc_number ASC");
    const rows = stmt.all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.formatArcRow(r));
  }

  private formatThreadRow(row: Record<string, unknown>): PlotThread {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      title: String(row.title),
      description: String(row.description),
      category: (row.category as "main_plot" | "sub_plot" | "character_arc" | "mystery") || "main_plot",
      status: (row.status as "open" | "progressing" | "resolved" | "dropped") || "open",
      introduced_chapter: Number(row.introduced_chapter || 1),
      target_resolution_chapter: row.target_resolution_chapter ? Number(row.target_resolution_chapter) : null,
      resolved_in_chapter: row.resolved_in_chapter ? Number(row.resolved_in_chapter) : null,
      notes: row.notes ? String(row.notes) : null,
      active_revision_id: row.active_revision_id ? String(row.active_revision_id) : null,
      retired_at: row.retired_at ? String(row.retired_at) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  private formatArcRow(row: Record<string, unknown>): StoryArc {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      arc_number: Number(row.arc_number),
      title: String(row.title),
      summary: String(row.summary),
      goals: JSON.parse(String(row.goals || "[]")),
      start_chapter: Number(row.start_chapter),
      end_chapter: row.end_chapter ? Number(row.end_chapter) : null,
      active_revision_id: row.active_revision_id ? String(row.active_revision_id) : null,
      retired_at: row.retired_at ? String(row.retired_at) : null,
      created_at: String(row.created_at),
    };
  }
}
