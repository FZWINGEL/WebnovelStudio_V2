import type { DatabaseSync } from "node:sqlite";
import type { MigrationStep } from "../migration.runner.js";
import { addColumnIfMissing } from "../sql-utils.js";

export const localFirstRetireMigration: MigrationStep = {
  version: 8,
  name: "008-local-first-retire",
  up(db: DatabaseSync) {
    addColumnIfMissing(db, "chapters", "retired_at", "DATETIME");
    addColumnIfMissing(db, "projects", "terminology_reviewed", "INTEGER NOT NULL DEFAULT 0");
    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(8, "008-local-first-retire");
  },
};
