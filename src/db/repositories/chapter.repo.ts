import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { Chapter, ChapterInput, ChapterDraft, ChapterDraftInput } from "../../core/models/index.js";
import { WorkflowConflictError } from "../errors.js";

export class ChapterRepository {
  constructor(private db: DatabaseSync) {}

  createChapter(chapter: ChapterInput & { project_id: string }): Chapter {
    const id = chapter.id || uuidv4();
    const stmt = this.db.prepare(`
      INSERT INTO chapters (
        id, project_id, arc_id, chapter_number, title, summary,
        pov_character_id, target_word_count, tension_level, cliffhanger_hook,
        beats, key_events, active_canon_ids, active_plot_thread_ids, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      chapter.project_id,
      chapter.arc_id || null,
      chapter.chapter_number,
      chapter.title,
      chapter.summary,
      chapter.pov_character_id || null,
      chapter.target_word_count || 2000,
      chapter.tension_level || 5,
      chapter.cliffhanger_hook || null,
      JSON.stringify(chapter.beats || []),
      JSON.stringify(chapter.key_events || []),
      JSON.stringify(chapter.active_canon_ids || []),
      JSON.stringify(chapter.active_plot_thread_ids || []),
      chapter.status || "outlined"
    );

    return this.getChapter(id)!;
  }

  getChapter(id: string): Chapter | null {
    const stmt = this.db.prepare("SELECT * FROM chapters WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatChapterRow(row);
  }

  getChapterByNumber(projectId: string, chapterNumber: number): Chapter | null {
    const stmt = this.db.prepare("SELECT * FROM chapters WHERE project_id = ? AND chapter_number = ? AND retired_at IS NULL");
    const row = stmt.get(projectId, chapterNumber) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatChapterRow(row);
  }

  listChapters(projectId: string): Chapter[] {
    const stmt = this.db.prepare("SELECT * FROM chapters WHERE project_id = ? AND retired_at IS NULL ORDER BY chapter_number ASC");
    const rows = stmt.all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.formatChapterRow(r));
  }

  updateChapter(id: string, updates: Partial<ChapterInput>): Chapter | null {
    const existing = this.getChapter(id);
    if (!existing) return null;

    const merged = { ...existing, ...updates };
    const stmt = this.db.prepare(`
      UPDATE chapters
      SET arc_id = ?, chapter_number = ?, title = ?, summary = ?,
          pov_character_id = ?, target_word_count = ?, tension_level = ?,
          cliffhanger_hook = ?, beats = ?, key_events = ?, active_canon_ids = ?,
          active_plot_thread_ids = ?, status = ?, approved_draft_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    stmt.run(
      merged.arc_id || null,
      merged.chapter_number,
      merged.title,
      merged.summary,
      merged.pov_character_id || null,
      merged.target_word_count,
      merged.tension_level,
      merged.cliffhanger_hook || null,
      JSON.stringify(merged.beats || []),
      JSON.stringify(merged.key_events || []),
      JSON.stringify(merged.active_canon_ids || []),
      JSON.stringify(merged.active_plot_thread_ids || []),
      merged.status,
      merged.approved_draft_id || null,
      id
    );

    return this.getChapter(id);
  }

  createWorkspace(input: { project_id: string; chapter_number: number; arc_id?: string | null }): Chapter {
    const existing = this.getChapterByNumber(input.project_id, input.chapter_number);
    if (existing) return existing;
    return this.createChapter({
      project_id: input.project_id,
      chapter_number: input.chapter_number,
      arc_id: input.arc_id || null,
      title: `Chapter ${input.chapter_number}`,
      summary: "(uncommitted)",
      beats: [],
      status: "outlined",
    });
  }

  saveWorkingPlan(chapterId: string, plan: Record<string, unknown>): Chapter | null {
    const existing = this.getChapter(chapterId);
    if (!existing) return null;
    this.db.prepare(
      `UPDATE chapters SET working_plan_json = ?, working_plan_updated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    ).run(JSON.stringify(plan), chapterId);
    return this.getChapter(chapterId);
  }

  applyPlanProjection(chapterId: string, plan: Record<string, unknown>): Chapter | null {
    const existing = this.getChapter(chapterId);
    if (!existing) return null;
    return this.updateChapter(chapterId, {
      title: String(plan.title || existing.title),
      summary: String(plan.summary || existing.summary),
      pov_character_id: (plan.pov_character_id as string | null | undefined) ?? existing.pov_character_id,
      target_word_count: Number(plan.target_word_count || existing.target_word_count),
      tension_level: Number(plan.tension_level || existing.tension_level),
      cliffhanger_hook: (plan.cliffhanger_hook as string | null | undefined) ?? existing.cliffhanger_hook,
      beats: (plan.beats as Chapter["beats"]) || existing.beats,
      key_events: (plan.key_events as string[]) || existing.key_events,
      active_canon_ids: (plan.active_canon_ids as string[]) || existing.active_canon_ids,
      active_plot_thread_ids: (plan.active_plot_thread_ids as string[]) || existing.active_plot_thread_ids,
    });
  }

  setActivePlanRevision(chapterId: string, revisionId: string | null): void {
    this.db.prepare("UPDATE chapters SET active_plan_revision_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .run(revisionId, chapterId);
  }

  setAcceptedSummaryRevision(chapterId: string, revisionId: string | null): void {
    this.db.prepare("UPDATE chapters SET accepted_summary_revision_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .run(revisionId, chapterId);
  }

  retireChapter(id: string): Chapter | null {
    this.db.prepare("UPDATE chapters SET retired_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return this.getChapter(id);
  }

  deleteChapter(id: string): void {
    this.retireChapter(id);
  }

  // --- Drafts ---
  createDraft(draft: ChapterDraftInput): ChapterDraft {
    const id = draft.id || uuidv4();

    // Determine latest version
    let version = draft.version;
    if (!version) {
      const vStmt = this.db.prepare("SELECT MAX(version) as max_v FROM chapter_drafts WHERE chapter_id = ?");
      const vRow = vStmt.get(draft.chapter_id) as { max_v: number | null } | undefined;
      version = (vRow?.max_v || 0) + 1;
    }

    const stmt = this.db.prepare(`
      INSERT INTO chapter_drafts (
        id, chapter_id, version, prose, word_count, model_name,
        temperature, generation_time_ms, audit_summary, is_approved
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      draft.chapter_id,
      version,
      draft.prose,
      draft.word_count || 0,
      draft.model_name,
      draft.temperature || 0.7,
      draft.generation_time_ms || 0,
      draft.audit_summary ? JSON.stringify(draft.audit_summary) : null,
      draft.is_approved ? 1 : 0
    );

    return this.getDraft(id)!;
  }

  getDraft(id: string): ChapterDraft | null {
    const stmt = this.db.prepare("SELECT * FROM chapter_drafts WHERE id = ?");
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatDraftRow(row);
  }

  listDraftsForChapter(chapterId: string): ChapterDraft[] {
    const stmt = this.db.prepare("SELECT * FROM chapter_drafts WHERE chapter_id = ? ORDER BY version DESC");
    const rows = stmt.all(chapterId) as Record<string, unknown>[];
    return rows.map((r) => this.formatDraftRow(r));
  }

  getApprovedDraft(chapterId: string): ChapterDraft | null {
    const stmt = this.db.prepare("SELECT * FROM chapter_drafts WHERE chapter_id = ? AND is_approved = 1 LIMIT 1");
    const row = stmt.get(chapterId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatDraftRow(row);
  }

  approveDraft(draftId: string): void {
    const draft = this.getDraft(draftId);
    if (!draft) throw new Error(`Draft ${draftId} not found`);
    if (draft.is_partial) {
      throw new WorkflowConflictError("PARTIAL_DRAFT", "Partial, failed, or cancelled drafts cannot be approved");
    }

    // Mark all drafts for this chapter as not approved
    this.db.prepare("UPDATE chapter_drafts SET is_approved = 0 WHERE chapter_id = ?").run(draft.chapter_id);

    // Mark this draft as approved
    this.db.prepare("UPDATE chapter_drafts SET is_approved = 1 WHERE id = ?").run(draftId);

    // Update chapter status and approved_draft_id
    this.db.prepare("UPDATE chapters SET status = 'approved', approved_draft_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .run(draftId, draft.chapter_id);
  }

  updateDraftAudit(draftId: string, auditSummary: unknown): void {
    this.db.prepare("UPDATE chapter_drafts SET audit_summary = ? WHERE id = ?")
      .run(JSON.stringify(auditSummary), draftId);
  }

  private formatChapterRow(row: Record<string, unknown>): Chapter {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      arc_id: row.arc_id ? String(row.arc_id) : null,
      chapter_number: Number(row.chapter_number),
      title: String(row.title),
      summary: String(row.summary),
      pov_character_id: row.pov_character_id ? String(row.pov_character_id) : null,
      target_word_count: Number(row.target_word_count || 2000),
      tension_level: Number(row.tension_level || 5),
      cliffhanger_hook: row.cliffhanger_hook ? String(row.cliffhanger_hook) : null,
      beats: JSON.parse(String(row.beats || "[]")),
      key_events: JSON.parse(String(row.key_events || "[]")),
      active_canon_ids: JSON.parse(String(row.active_canon_ids || "[]")),
      active_plot_thread_ids: JSON.parse(String(row.active_plot_thread_ids || "[]")),
      status: (row.status as "outlined" | "drafting" | "audited" | "approved") || "outlined",
      approved_draft_id: row.approved_draft_id ? String(row.approved_draft_id) : null,
      active_plan_revision_id: row.active_plan_revision_id ? String(row.active_plan_revision_id) : null,
      accepted_summary_revision_id: row.accepted_summary_revision_id ? String(row.accepted_summary_revision_id) : null,
      working_plan_json: row.working_plan_json ? JSON.parse(String(row.working_plan_json)) : null,
      working_plan_updated_at: row.working_plan_updated_at ? String(row.working_plan_updated_at) : null,
      retired_at: row.retired_at ? String(row.retired_at) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  private formatDraftRow(row: Record<string, unknown>): ChapterDraft {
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
      origin: (row.origin as ChapterDraft["origin"]) || null,
      run_id: row.run_id ? String(row.run_id) : null,
      is_partial: Boolean(row.is_partial),
      created_at: String(row.created_at),
    };
  }
}
