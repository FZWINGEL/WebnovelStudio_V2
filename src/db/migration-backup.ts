import fs from "node:fs";
import path from "node:path";

export function createPreMigrationBackup(dbPath: string): string {
  const backupPath = `${dbPath}.pre-migration.bak`;
  fs.copyFileSync(dbPath, backupPath);
  return backupPath;
}

export function backupPathFor(dbPath: string): string {
  return path.resolve(`${dbPath}.pre-migration.bak`);
}
