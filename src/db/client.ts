import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config/index.js";

let dbInstance: DatabaseSync | null = null;

export function getDatabase(customPath?: string): DatabaseSync {
  if (customPath) {
    const customDb = new DatabaseSync(customPath);
    initializeSchema(customDb);
    return customDb;
  }

  if (!dbInstance) {
    const dbDir = path.dirname(config.dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    dbInstance = new DatabaseSync(config.dbPath);
    initializeSchema(dbInstance);
  }

  return dbInstance;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON;");
  
  // Find schema.sql path (works both from src and dist)
  const candidatePaths = [
    path.resolve(import.meta.dirname, "schema.sql"),
    path.resolve(import.meta.dirname, "../src/db/schema.sql"),
    path.resolve(process.cwd(), "src/db/schema.sql")
  ];

  let schemaSql = "";
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      schemaSql = fs.readFileSync(p, "utf-8");
      break;
    }
  }

  if (schemaSql) {
    db.exec(schemaSql);
  } else {
    throw new Error("Could not locate schema.sql file for database initialization");
  }
}
