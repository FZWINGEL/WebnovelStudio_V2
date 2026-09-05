import type { DatabaseSync } from "node:sqlite";
import { addColumnIfMissing } from "../sql-utils.js";
import type { MigrationStep } from "../migration.runner.js";

export const settlementMigration: MigrationStep = {
  version: 5,
  name: "005-settlement",
  up(db: DatabaseSync) {
    addColumnIfMissing(db, "projects", "continuity_dirty_from_chapter", "INTEGER");
    db.exec(`
      CREATE TABLE IF NOT EXISTS settlement_runs (
        id TEXT PRIMARY KEY,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        source_draft_id TEXT,
        status TEXT NOT NULL,
        error TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS settlement_proposals (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        source_draft_id TEXT,
        origin TEXT NOT NULL,
        kind TEXT NOT NULL,
        criticality TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        quoted_evidence TEXT,
        confidence REAL,
        decision TEXT NOT NULL DEFAULT 'pending',
        decision_note TEXT,
        prior_revision_id TEXT,
        resulting_revision_id TEXT,
        decided_at DATETIME,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(5, "005-settlement");
  },
};
