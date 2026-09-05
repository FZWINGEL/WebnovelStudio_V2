import type { DatabaseSync } from "node:sqlite";
import type { MigrationStep } from "../migration.runner.js";

export const auditApprovalMigration: MigrationStep = {
  version: 4,
  name: "004-audit-approval",
  up(db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS audit_runs (
        id TEXT PRIMARY KEY,
        draft_id TEXT NOT NULL REFERENCES chapter_drafts(id) ON DELETE CASCADE,
        layer TEXT NOT NULL,
        status TEXT NOT NULL,
        input_hash TEXT,
        prose_hash TEXT,
        plan_revision_id TEXT,
        canon_revision_set_hash TEXT,
        termbase_revision_set_hash TEXT,
        rule_set_version TEXT,
        score REAL,
        summary TEXT,
        error TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS audit_findings (
        id TEXT PRIMARY KEY,
        audit_run_id TEXT NOT NULL REFERENCES audit_runs(id) ON DELETE CASCADE,
        draft_id TEXT NOT NULL,
        layer TEXT NOT NULL,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        quoted_span TEXT,
        suggested_fix TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS finding_waivers (
        id TEXT PRIMARY KEY,
        finding_id TEXT NOT NULL REFERENCES audit_findings(id) ON DELETE CASCADE,
        rationale TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(4, "004-audit-approval");
  },
};
