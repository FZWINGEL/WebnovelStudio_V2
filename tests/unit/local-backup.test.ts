import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { copyDatabaseFile } from "../../src/core/studio/local-backup.js";

describe("local backup copy", () => {
  it("copies a sqlite file and refuses memory paths", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wsv2-bak-"));
    const source = path.join(dir, "webnovel_studio.db");
    const dest = path.join(dir, "restore.db");
    const db = new DatabaseSync(source);
    db.exec("CREATE TABLE example (value TEXT); INSERT INTO example VALUES ('preserved')");
    db.close();
    copyDatabaseFile(source, dest);
    const copied = new DatabaseSync(dest);
    expect(copied.prepare("SELECT value FROM example").get()).toEqual({ value: "preserved" });
    copied.close();
    expect(() => copyDatabaseFile(":memory:", dest)).toThrow(/In-memory/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
