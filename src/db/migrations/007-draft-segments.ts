import type { DatabaseSync } from "node:sqlite";
import type { MigrationStep } from "../migration.runner.js";

export const draftSegmentsMigration: MigrationStep = {
  version: 7,
  name: "007-draft-segments",
  up(db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS draft_segments (
        id TEXT PRIMARY KEY,
        draft_id TEXT NOT NULL REFERENCES chapter_drafts(id) ON DELETE CASCADE,
        beat_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        prose TEXT NOT NULL,
        source_run_id TEXT,
        parent_segment_id TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_draft_segments_draft ON draft_segments(draft_id, sequence);
    `);
    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(7, "007-draft-segments");
  },
};
