import type { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import type { MigrationStep } from "../migration.runner.js";
import { addColumnIfMissing } from "../sql-utils.js";

function seedRevision(
  db: DatabaseSync,
  projectId: string,
  targetType: string,
  targetId: string,
  payload: Record<string, unknown>,
): string {
  const id = uuidv4();
  db.prepare(`
    INSERT INTO authoritative_revisions (
      id, project_id, target_type, target_id, parent_revision_id,
      payload, source_option_id, source_proposal_id
    ) VALUES (?, ?, ?, ?, NULL, ?, NULL, NULL)
  `).run(id, projectId, targetType, targetId, JSON.stringify(payload));
  return id;
}

export const authorityBoundaryMigration: MigrationStep = {
  version: 2,
  name: "002-authority-boundary",
  up(db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS authoritative_revisions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        parent_revision_id TEXT,
        payload TEXT NOT NULL,
        source_option_id TEXT,
        source_proposal_id TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_revisions_target
        ON authoritative_revisions(target_type, target_id, created_at);
    `);

    addColumnIfMissing(db, "generation_options", "source_run_id", "TEXT");
    addColumnIfMissing(db, "chapters", "active_plan_revision_id", "TEXT");
    addColumnIfMissing(db, "chapters", "accepted_summary_revision_id", "TEXT");
    addColumnIfMissing(db, "chapters", "working_plan_json", "TEXT");
    addColumnIfMissing(db, "chapters", "working_plan_updated_at", "DATETIME");
    addColumnIfMissing(db, "story_arcs", "active_revision_id", "TEXT");
    addColumnIfMissing(db, "story_arcs", "retired_at", "DATETIME");
    addColumnIfMissing(db, "canon_entities", "active_revision_id", "TEXT");
    addColumnIfMissing(db, "canon_entities", "retired_at", "DATETIME");
    addColumnIfMissing(db, "termbase", "active_revision_id", "TEXT");
    addColumnIfMissing(db, "termbase", "retired_at", "DATETIME");
    addColumnIfMissing(db, "plot_threads", "active_revision_id", "TEXT");
    addColumnIfMissing(db, "plot_threads", "retired_at", "DATETIME");

    const arcs = db.prepare("SELECT * FROM story_arcs WHERE active_revision_id IS NULL").all() as Record<string, unknown>[];
    for (const arc of arcs) {
      const revisionId = seedRevision(db, String(arc.project_id), "story_arc", String(arc.id), {
        arc_number: arc.arc_number,
        title: arc.title,
        summary: arc.summary,
        goals: JSON.parse(String(arc.goals || "[]")),
        start_chapter: arc.start_chapter,
        end_chapter: arc.end_chapter,
      });
      db.prepare("UPDATE story_arcs SET active_revision_id = ? WHERE id = ?").run(revisionId, String(arc.id));
    }

    const entities = db.prepare("SELECT * FROM canon_entities WHERE active_revision_id IS NULL AND retired_at IS NULL").all() as Record<string, unknown>[];
    for (const entity of entities) {
      const revisionId = seedRevision(db, String(entity.project_id), "canon_entity", String(entity.id), {
        category: entity.category,
        name: entity.name,
        aliases: JSON.parse(String(entity.aliases || "[]")),
        pinyin: entity.pinyin,
        power_level: entity.power_level,
        power_rank: entity.power_rank,
        role: entity.role,
        personality_traits: JSON.parse(String(entity.personality_traits || "[]")),
        voice_description: entity.voice_description,
        secrets: JSON.parse(String(entity.secrets || "[]")),
        goals: JSON.parse(String(entity.goals || "[]")),
        status: entity.status,
        attributes: JSON.parse(String(entity.attributes || "{}")),
        introduced_in_chapter: entity.introduced_in_chapter,
      });
      db.prepare("UPDATE canon_entities SET active_revision_id = ? WHERE id = ?").run(revisionId, String(entity.id));
    }

    const terms = db.prepare("SELECT * FROM termbase WHERE active_revision_id IS NULL AND retired_at IS NULL").all() as Record<string, unknown>[];
    for (const term of terms) {
      const revisionId = seedRevision(db, String(term.project_id), "term", String(term.id), {
        concept_id: term.concept_id,
        category: term.category,
        source_term: term.source_term,
        english_translation: term.english_translation,
        pinyin: term.pinyin,
        forbidden_substitutions: JSON.parse(String(term.forbidden_substitutions || "[]")),
        required_context_note: term.required_context_note,
        is_locked: Boolean(term.is_locked),
      });
      db.prepare("UPDATE termbase SET active_revision_id = ? WHERE id = ?").run(revisionId, String(term.id));
    }

    const threads = db.prepare("SELECT * FROM plot_threads WHERE active_revision_id IS NULL AND retired_at IS NULL").all() as Record<string, unknown>[];
    for (const thread of threads) {
      const revisionId = seedRevision(db, String(thread.project_id), "plot_thread", String(thread.id), {
        title: thread.title,
        description: thread.description,
        category: thread.category,
        status: thread.status,
        introduced_chapter: thread.introduced_chapter,
        target_resolution_chapter: thread.target_resolution_chapter,
        resolved_in_chapter: thread.resolved_in_chapter,
        notes: thread.notes,
      });
      db.prepare("UPDATE plot_threads SET active_revision_id = ? WHERE id = ?").run(revisionId, String(thread.id));
    }

    const chapters = db.prepare("SELECT * FROM chapters WHERE active_plan_revision_id IS NULL").all() as Record<string, unknown>[];
    for (const chapter of chapters) {
      const beats = JSON.parse(String(chapter.beats || "[]")) as unknown[];
      if (beats.length === 0) continue;
      const revisionId = seedRevision(db, String(chapter.project_id), "chapter_plan", String(chapter.id), {
        title: chapter.title,
        summary: chapter.summary,
        pov_character_id: chapter.pov_character_id,
        target_word_count: chapter.target_word_count,
        tension_level: chapter.tension_level,
        cliffhanger_hook: chapter.cliffhanger_hook,
        beats,
        key_events: JSON.parse(String(chapter.key_events || "[]")),
        active_canon_ids: JSON.parse(String(chapter.active_canon_ids || "[]")),
        active_plot_thread_ids: JSON.parse(String(chapter.active_plot_thread_ids || "[]")),
      });
      db.prepare("UPDATE chapters SET active_plan_revision_id = ? WHERE id = ?").run(revisionId, String(chapter.id));
    }

    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(
      2,
      "002-authority-boundary",
    );
  },
};
