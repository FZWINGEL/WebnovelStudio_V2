import type { DatabaseSync } from "node:sqlite";
import { DatabaseRecoveryError } from "./errors.js";
import { createPreMigrationBackup } from "./migration-backup.js";

export interface MigrationStep {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

export function getUserVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  return Number(row.user_version);
}

export function setUserVersion(db: DatabaseSync, version: number): void {
  db.exec(`PRAGMA user_version = ${version}`);
}

export function pendingMigrations(db: DatabaseSync, steps: MigrationStep[]): MigrationStep[] {
  const current = getUserVersion(db);
  return steps
    .filter((step) => step.version > current)
    .sort((a, b) => a.version - b.version);
}

export function applyPendingMigrations(
  db: DatabaseSync,
  steps: MigrationStep[],
  options?: { dbPath?: string },
): { applied: number[]; backupPath?: string } {
  const pending = pendingMigrations(db, steps);
  if (pending.length === 0) {
    return { applied: [] };
  }

  let backupPath: string | undefined;
  if (options?.dbPath && options.dbPath !== ":memory:") {
    backupPath = createPreMigrationBackup(options.dbPath);
  }

  const applied: number[] = [];
  for (const step of pending) {
    try {
      db.exec("BEGIN IMMEDIATE");
      step.up(db);
      setUserVersion(db, step.version);
      db.exec("COMMIT");
      applied.push(step.version);
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore rollback errors on a broken connection
      }
      throw new DatabaseRecoveryError(
        `Migration ${step.version} (${step.name}) failed. Restore from backup before reopening the project.`,
        { backupPath, cause: error },
      );
    }
  }

  return { applied, backupPath };
}
