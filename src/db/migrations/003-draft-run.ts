import type { DatabaseSync } from "node:sqlite";
import type { MigrationStep } from "../migration.runner.js";
import { addColumnIfMissing } from "../sql-utils.js";

export const draftRunMigration: MigrationStep = {
  version: 3,
  name: "003-draft-run",
  up(db: DatabaseSync) {
    addColumnIfMissing(db, "chapters", "working_prose", "TEXT");
    addColumnIfMissing(db, "chapters", "working_prose_updated_at", "DATETIME");
    addColumnIfMissing(db, "chapters", "working_prose_based_on_draft_id", "TEXT");
    addColumnIfMissing(db, "chapter_drafts", "parent_draft_id", "TEXT");
    addColumnIfMissing(db, "chapter_drafts", "content_hash", "TEXT");
    addColumnIfMissing(db, "chapter_drafts", "origin", "TEXT");
    addColumnIfMissing(db, "chapter_drafts", "run_id", "TEXT");
    addColumnIfMissing(db, "chapter_drafts", "is_partial", "INTEGER NOT NULL DEFAULT 0");

    db.exec(`
      CREATE TABLE IF NOT EXISTS context_receipts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        plan_revision_id TEXT,
        canon_revision_set_hash TEXT,
        termbase_revision_set_hash TEXT,
        sources_json TEXT NOT NULL DEFAULT '[]',
        system_message TEXT NOT NULL,
        user_message TEXT NOT NULL,
        provider_options TEXT NOT NULL DEFAULT '{}',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS generation_runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        stage TEXT NOT NULL,
        reference_id TEXT,
        context_receipt_id TEXT,
        resumed_from_run_id TEXT,
        frozen_request TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'queued',
        provider TEXT,
        model TEXT,
        options TEXT NOT NULL DEFAULT '{}',
        token_usage TEXT,
        error TEXT,
        cancel_requested_at DATETIME,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at DATETIME
      );
      CREATE INDEX IF NOT EXISTS idx_runs_status ON generation_runs(status);
    `);

    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(3, "003-draft-run");
  },
};
