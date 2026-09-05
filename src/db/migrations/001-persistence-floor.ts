import type { DatabaseSync } from "node:sqlite";
import type { MigrationStep } from "../migration.runner.js";

export const persistenceFloorMigration: MigrationStep = {
  version: 1,
  name: "001-persistence-floor",
  up(db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)").run(
      1,
      "001-persistence-floor",
    );
  },
};
