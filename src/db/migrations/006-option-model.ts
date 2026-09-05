import type { DatabaseSync } from "node:sqlite";
import type { MigrationStep } from "../migration.runner.js";
import { addColumnIfMissing } from "../sql-utils.js";

export const optionModelMigration: MigrationStep = {
  version: 6,
  name: "006-option-model",
  up(db: DatabaseSync) {
    addColumnIfMissing(db, "generation_options", "status", "TEXT NOT NULL DEFAULT 'active'");
    addColumnIfMissing(db, "generation_options", "parent_option_ids", "TEXT");
    addColumnIfMissing(db, "generation_options", "committed_at", "DATETIME");
    addColumnIfMissing(db, "generation_options", "comparison_json", "TEXT");
    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(6, "006-option-model");
  },
};
