import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config/index.js";
import { applyPendingMigrations } from "./migration.runner.js";
import { MIGRATIONS } from "./migrations/index.js";

let dbInstance: DatabaseSync | null = null;

export interface InitializeSchemaOptions {
  dbPath?: string;
}

export function getDatabase(customPath?: string): DatabaseSync {
  if (customPath) {
    const customDb = new DatabaseSync(customPath);
    initializeSchema(customDb, { dbPath: customPath });
    return customDb;
  }

  if (!dbInstance) {
    const dbDir = path.dirname(config.dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    dbInstance = new DatabaseSync(config.dbPath);
    initializeSchema(dbInstance, { dbPath: config.dbPath });
  }

  return dbInstance;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function applyBaselineSchema(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON;");

  const candidatePaths = [
    path.resolve(import.meta.dirname, "schema.sql"),
    path.resolve(import.meta.dirname, "../src/db/schema.sql"),
    path.resolve(process.cwd(), "src/db/schema.sql"),
  ];

  let schemaSql = "";
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      schemaSql = fs.readFileSync(p, "utf-8");
      break;
    }
  }

  if (!schemaSql) {
    throw new Error("Could not locate schema.sql file for database initialization");
  }

  db.exec(schemaSql);
}

export function initializeSchema(db: DatabaseSync, options?: InitializeSchemaOptions): void {
  applyBaselineSchema(db);
  applyPendingMigrations(db, MIGRATIONS, { dbPath: options?.dbPath });
  try {
    db.prepare(
      "UPDATE generation_runs SET status = 'interrupted', completed_at = CURRENT_TIMESTAMP WHERE status IN ('queued', 'running')",
    ).run();
  } catch {
    // generation_runs may not exist on a baseline-only database that failed before 0C
  }
}
