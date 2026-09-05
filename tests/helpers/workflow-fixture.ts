import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { applyBaselineSchema, initializeSchema } from "../../src/db/client.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";

export interface WorkflowFixture {
  dbPath: string;
  dir: string;
  db: DatabaseSync;
  repos: Repositories;
  provider: MockProvider;
  close(): void;
}

export function createTempDir(prefix = "wsv2-workflow-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function createPreRunnerDatabase(dir: string): { dbPath: string; db: DatabaseSync } {
  const dbPath = path.join(dir, "pre-runner.db");
  const db = new DatabaseSync(dbPath);
  applyBaselineSchema(db);
  return { dbPath, db };
}

export function openWorkflowDatabase(dbPath: string): WorkflowFixture {
  const db = new DatabaseSync(dbPath);
  initializeSchema(db, { dbPath });
  return {
    dbPath,
    dir: path.dirname(dbPath),
    db,
    repos: createRepositories(db),
    provider: new MockProvider(),
    close() {
      db.close();
    },
  };
}

export function createMemoryWorkflow(): Omit<WorkflowFixture, "dbPath" | "dir"> {
  const db = new DatabaseSync(":memory:");
  initializeSchema(db);
  return {
    db,
    repos: createRepositories(db),
    provider: new MockProvider(),
    close() {
      db.close();
    },
  };
}

export function insertPreRunnerProject(
  db: DatabaseSync,
  values?: { id?: string; title?: string; slug?: string },
): { id: string; title: string; slug: string } {
  const id = values?.id ?? "pre-runner-project";
  const title = values?.title ?? "Pre-runner Novel";
  const slug = values?.slug ?? `pre-runner-${Date.now()}`;
  db.prepare(
    `INSERT INTO projects (id, title, slug, genre, inspiration_tradition)
     VALUES (?, ?, ?, 'cultivation', 'translated_cultivation')`,
  ).run(id, title, slug);
  return { id, title, slug };
}

export function cleanupTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}
