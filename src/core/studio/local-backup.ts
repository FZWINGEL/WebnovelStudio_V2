import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../db/client.js";
import { latestMigrationVersion } from "../../db/migrations/index.js";
import { DatabaseRecoveryError, WorkflowConflictError } from "../../db/errors.js";
import { hasActiveRunControllers } from "../../server/run-controller.js";

/** SQLite creates a consistent snapshot, including committed WAL pages. */
export function snapshotDatabase(db: DatabaseSync, destination: string): void {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  db.prepare("VACUUM INTO ?").run(destination);
}

export function copyDatabaseFile(sourcePath: string, destination: string): void {
  if (!sourcePath || sourcePath === ":memory:") throw new Error("In-memory databases cannot be copied as files");
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  try { snapshotDatabase(source, destination); } finally { source.close(); }
}

function validateDatabase(db: DatabaseSync): void {
  const integrity = db.prepare("PRAGMA integrity_check").all() as Array<{ integrity_check: string }>;
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") throw new Error("SQLite integrity check failed");
  if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Backup contains broken references");
  const columns = db.prepare("PRAGMA table_info(projects)").all() as Array<{ name: string }>;
  if (!["id", "title", "slug"].every((name) => columns.some((column) => column.name === name))) {
    throw new Error("Backup is not a WebnovelStudio database");
  }
  const version = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (version.user_version > latestMigrationVersion()) throw new Error("Backup requires a newer version of WebnovelStudio");
}

/** A valid SQLite container may still have an incomplete application schema. */
function validateCurrentSchema(db: DatabaseSync): void {
  const reference = new DatabaseSync(":memory:");
  try {
    initializeSchema(reference);
    const tables = reference.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>;
    for (const { name } of tables) {
      const expected = reference.prepare("SELECT name, type FROM pragma_table_info(?)").all(name) as Array<{ name: string; type: string }>;
      const actual = db.prepare("SELECT name, type FROM pragma_table_info(?)").all(name) as Array<{ name: string; type: string }>;
      if (expected.some((column) => !actual.some((present) => present.name === column.name && present.type === column.type))) {
        throw new Error(`Backup has an incomplete ${name} table`);
      }
    }
  } finally { reference.close(); }
}

/** Validate and upgrade off to the side; repositories retain this DatabaseSync object. */
export function restoreDatabase(db: DatabaseSync, bytes: Buffer): { dbPath: string; backupPath: string } {
  const dbPath = db.location();
  if (!dbPath) throw new WorkflowConflictError("MEMORY_DATABASE", "In-memory databases cannot be restored from a file");
  if (!bytes.length || bytes.subarray(0, 16).toString("binary") !== "SQLite format 3\0") {
    throw new WorkflowConflictError("INVALID_BACKUP", "Choose a valid SQLite database backup");
  }
  const active = db.prepare("SELECT COUNT(*) AS count FROM generation_runs WHERE status = 'running'").get() as { count: number };
  if (active.count || hasActiveRunControllers()) {
    throw new WorkflowConflictError("GENERATION_ACTIVE", "Wait for generation to stop before restoring a backup");
  }

  const id = randomUUID();
  const stagedPath = `${dbPath}.restore-${id}.tmp`;
  const displacedPath = `${dbPath}.previous-${id}.tmp`;
  const backupPath = `${dbPath}.pre-restore-${id}.bak`;
  let displaced = false;
  let installed = false;
  try {
    fs.writeFileSync(stagedPath, bytes, { flag: "wx" });
    let candidate: DatabaseSync | undefined;
    try {
      candidate = new DatabaseSync(stagedPath);
      validateDatabase(candidate);
      initializeSchema(candidate, { dbPath: stagedPath });
      validateDatabase(candidate);
      validateCurrentSchema(candidate);
    } catch (error) {
      throw new WorkflowConflictError("INVALID_BACKUP", `Backup was not restored: ${error instanceof Error ? error.message : String(error)}`);
    } finally { candidate?.close(); }

    snapshotDatabase(db, backupPath);
    db.close();
    try {
      fs.renameSync(dbPath, displacedPath);
      displaced = true;
      fs.renameSync(stagedPath, dbPath);
      installed = true;
      db.open();
      initializeSchema(db, { dbPath });
      validateDatabase(db);
    } catch (error) {
      try {
        try { db.close(); } catch { /* The replacement may not have opened. */ }
        if (installed) fs.rmSync(dbPath);
        if (displaced) fs.renameSync(displacedPath, dbPath);
        db.open();
        db.exec("PRAGMA foreign_keys = ON");
      } catch (recoveryError) {
        throw new DatabaseRecoveryError("Restore failed; recover the database from the saved backup.", { backupPath, cause: recoveryError });
      }
      throw new DatabaseRecoveryError("Restore failed. The original database is still active.", { backupPath, cause: error });
    }
    fs.rmSync(displacedPath, { force: true });
    return { dbPath, backupPath };
  } finally {
    fs.rmSync(stagedPath, { force: true });
    fs.rmSync(`${stagedPath}.pre-migration.bak`, { force: true });
  }
}
