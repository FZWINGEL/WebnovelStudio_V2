import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { Project, ProjectInput, StoryBible, StoryBibleInput } from "../../core/models/index.js";

export class ProjectRepository {
  constructor(private db: DatabaseSync) {}

  createProject(project: ProjectInput): Project {
    const id = project.id || uuidv4();
    const stmt = this.db.prepare(`
      INSERT INTO projects (id, title, slug, genre, sub_genre, target_language, inspiration_tradition, summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      project.title,
      project.slug,
      project.genre || "cultivation",
      project.sub_genre || null,
      project.target_language || "en",
      project.inspiration_tradition || "translated_cultivation",
      project.summary || null
    );

    return this.getProject(id)!;
  }

  getProject(id: string): Project | null {
    const stmt = this.db.prepare("SELECT * FROM projects WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatProjectRow(row);
  }

  getProjectBySlug(slug: string): Project | null {
    const stmt = this.db.prepare("SELECT * FROM projects WHERE slug = ?");
    const row = stmt.get(slug) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatProjectRow(row);
  }

  listProjects(): Project[] {
    const stmt = this.db.prepare("SELECT * FROM projects ORDER BY updated_at DESC");
    const rows = stmt.all() as Record<string, unknown>[];
    return rows.map((row) => this.formatProjectRow(row));
  }

  updateProject(id: string, updates: Partial<ProjectInput>): Project | null {
    const existing = this.getProject(id);
    if (!existing) return null;

    const merged = { ...existing, ...updates, updated_at: new Date().toISOString() };
    const stmt = this.db.prepare(`
      UPDATE projects
      SET title = ?, slug = ?, genre = ?, sub_genre = ?, target_language = ?, inspiration_tradition = ?, summary = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    stmt.run(
      merged.title,
      merged.slug,
      merged.genre,
      merged.sub_genre || null,
      merged.target_language,
      merged.inspiration_tradition,
      merged.summary || null,
      id
    );

    return this.getProject(id);
  }

  deleteProject(id: string): void {
    const stmt = this.db.prepare("DELETE FROM projects WHERE id = ?");
    stmt.run(id);
  }

  setContinuityDirtyFrom(id: string, chapterNumber: number | null): void {
    if (chapterNumber == null) {
      this.db.prepare("UPDATE projects SET continuity_dirty_from_chapter = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .run(id);
      return;
    }
    this.db.prepare(`
      UPDATE projects
      SET continuity_dirty_from_chapter = CASE
        WHEN continuity_dirty_from_chapter IS NULL OR continuity_dirty_from_chapter > ? THEN ?
        ELSE continuity_dirty_from_chapter
      END,
      updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(chapterNumber, chapterNumber, id);
  }

  markTerminologyReviewed(id: string): Project | null {
    this.db.prepare("UPDATE projects SET terminology_reviewed = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return this.getProject(id);
  }

  private formatProjectRow(row: Record<string, unknown>): Project {
    return {
      id: String(row.id),
      title: String(row.title),
      slug: String(row.slug),
      genre: String(row.genre || "cultivation"),
      sub_genre: row.sub_genre ? String(row.sub_genre) : null,
      target_language: String(row.target_language || "en"),
      inspiration_tradition: String(row.inspiration_tradition || "translated_cultivation"),
      summary: row.summary ? String(row.summary) : null,
      continuity_dirty_from_chapter: row.continuity_dirty_from_chapter == null ? null : Number(row.continuity_dirty_from_chapter),
      terminology_reviewed: Boolean(row.terminology_reviewed),
      created_at: row.created_at ? String(row.created_at) : undefined,
      updated_at: row.updated_at ? String(row.updated_at) : undefined,
    };
  }

  createStoryBible(bible: StoryBibleInput): StoryBible {
    const id = bible.id || uuidv4();
    
    // If setting as active, deactivate existing ones
    if (bible.is_active !== false) {
      this.db.prepare("UPDATE story_bibles SET is_active = 0 WHERE project_id = ?").run(bible.project_id);
    }

    const stmt = this.db.prepare(`
      INSERT INTO story_bibles (id, project_id, premise, core_conflict, themes, tone_guidelines, target_audience, serialization_hooks, forbidden_tropes, version, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      bible.project_id,
      bible.premise,
      bible.core_conflict,
      JSON.stringify(bible.themes || []),
      bible.tone_guidelines,
      bible.target_audience || null,
      JSON.stringify(bible.serialization_hooks || []),
      JSON.stringify(bible.forbidden_tropes || []),
      bible.version || 1,
      bible.is_active !== false ? 1 : 0
    );

    return this.getStoryBible(id)!;
  }

  getStoryBible(id: string): StoryBible | null {
    const stmt = this.db.prepare("SELECT * FROM story_bibles WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatStoryBibleRow(row);
  }

  getActiveStoryBible(projectId: string): StoryBible | null {
    const stmt = this.db.prepare("SELECT * FROM story_bibles WHERE project_id = ? AND is_active = 1 ORDER BY version DESC LIMIT 1");
    const row = stmt.get(projectId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatStoryBibleRow(row);
  }

  listStoryBibles(projectId: string): StoryBible[] {
    const stmt = this.db.prepare("SELECT * FROM story_bibles WHERE project_id = ? ORDER BY version DESC");
    const rows = stmt.all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.formatStoryBibleRow(r));
  }

  private formatStoryBibleRow(row: Record<string, unknown>): StoryBible {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      premise: String(row.premise),
      core_conflict: String(row.core_conflict),
      themes: JSON.parse(String(row.themes || "[]")),
      tone_guidelines: String(row.tone_guidelines),
      target_audience: row.target_audience ? String(row.target_audience) : null,
      serialization_hooks: JSON.parse(String(row.serialization_hooks || "[]")),
      forbidden_tropes: JSON.parse(String(row.forbidden_tropes || "[]")),
      version: Number(row.version),
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }
}
