import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories } from "../../src/db/repositories/index.js";
import { restoreDatabase, snapshotDatabase } from "../../src/core/studio/local-backup.js";
import express from "express";
import { createStudioRoutes } from "../../src/server/routes/studio.routes.js";
import { registerRunController, releaseRunController } from "../../src/server/run-controller.js";
import { latestMigrationVersion } from "../../src/db/migrations/index.js";

describe("safe local database restore", () => {
  let dir: string;
  let db: DatabaseSync;
  let incoming: Buffer;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "wsv2-restore-test-"));
    db = new DatabaseSync(path.join(dir, "active.db"));
    initializeSchema(db);
    createRepositories(db).projects.createProject({ title: "Original", slug: "original" });
    const candidate = new DatabaseSync(path.join(dir, "incoming.db"));
    initializeSchema(candidate);
    createRepositories(candidate).projects.createProject({ title: "Restored", slug: "restored" });
    candidate.close();
    incoming = fs.readFileSync(path.join(dir, "incoming.db"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects a bad HTTP upload while the original repositories remain usable", async () => {
    const repos = createRepositories(db);
    const app = express();
    app.use("/api", createStudioRoutes(repos, db));
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.on("listening", resolve));
    const address = server.address() as { port: number };
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/studio/restore`, {
        method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: "not sqlite",
      });
      expect(response.status).toBe(409);
      expect(repos.projects.listProjects().map((project) => project.title)).toEqual(["Original"]);
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  });

  it("validates SQLite contents rather than only the file header", () => {
    const broken = Buffer.concat([Buffer.from("SQLite format 3\0"), Buffer.alloc(4096)]);
    expect(() => restoreDatabase(db, broken)).toThrow(/Backup was not restored/);
    expect(createRepositories(db).projects.listProjects()[0]?.title).toBe("Original");
  });

  it("rejects an incomplete application schema even with the current version stamp", () => {
    const incompletePath = path.join(dir, "incomplete.db");
    const incomplete = new DatabaseSync(incompletePath);
    incomplete.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT, slug TEXT); PRAGMA user_version = ${latestMigrationVersion()}`);
    incomplete.close();
    expect(() => restoreDatabase(db, fs.readFileSync(incompletePath))).toThrow(/Backup was not restored/);
    expect(createRepositories(db).projects.listProjects()[0]?.title).toBe("Original");
  });

  it("serves restored data through the existing HTTP app without a restart", async () => {
    const repos = createRepositories(db);
    const app = express();
    app.use("/api", createStudioRoutes(repos, db));
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.on("listening", resolve));
    try {
      const { port } = server.address() as { port: number };
      const response = await fetch(`http://127.0.0.1:${port}/api/studio/restore`, {
        method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(incoming),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ success: true, data: { restartRequired: false } });
      expect(repos.projects.listProjects().map((project) => project.title)).toEqual(["Restored"]);
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  });

  it("reopens the same connection and preserves a readable recovery snapshot", () => {
    const repos = createRepositories(db);
    const restored = restoreDatabase(db, incoming);
    expect(repos.projects.listProjects().map((project) => project.title)).toEqual(["Restored"]);
    repos.projects.createProject({ title: "After restore", slug: "after-restore" });
    const recovery = new DatabaseSync(restored.backupPath, { readOnly: true });
    expect(createRepositories(recovery).projects.listProjects()[0]?.title).toBe("Original");
    recovery.close();
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  });

  it("recovers the original database if installing the validated file fails", () => {
    const rename = fs.renameSync.bind(fs);
    vi.spyOn(fs, "renameSync").mockImplementation((source, destination) => {
      if (String(source).includes(".restore-")) throw new Error("Simulated disk failure");
      rename(source, destination);
    });
    expect(() => restoreDatabase(db, incoming)).toThrow(/original database is still active/);
    expect(createRepositories(db).projects.listProjects()[0]?.title).toBe("Original");
  });

  it("captures committed WAL data and refuses restore while generation is running", () => {
    db.exec("PRAGMA journal_mode = WAL");
    const repos = createRepositories(db);
    const project = repos.projects.createProject({ title: "WAL project", slug: "wal-project" });
    const destination = path.join(dir, "wal-snapshot.db");
    snapshotDatabase(db, destination);
    const copied = new DatabaseSync(destination, { readOnly: true });
    expect(createRepositories(copied).projects.getProject(project.id)?.title).toBe("WAL project");
    copied.close();
    repos.runs.createRun({ project_id: project.id, stage: "draft", status: "running" });
    expect(() => restoreDatabase(db, incoming)).toThrow(/generation to stop/);
    expect(repos.projects.getProject(project.id)?.title).toBe("WAL project");
  });

  it("waits for cancelled provider work to unwind before replacing the database", () => {
    registerRunController("restore-cancelled-run").abort();
    try {
      expect(() => restoreDatabase(db, incoming)).toThrow(/generation to stop/);
      expect(createRepositories(db).projects.listProjects()[0]?.title).toBe("Original");
    } finally { releaseRunController("restore-cancelled-run"); }
    restoreDatabase(db, incoming);
    expect(createRepositories(db).projects.listProjects()[0]?.title).toBe("Restored");
  });
});
