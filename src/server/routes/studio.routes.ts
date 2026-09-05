import { Router, raw } from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Repositories } from "../../db/repositories/index.js";
import { ensureDemoProject, studioNavPayload } from "../../core/studio/demo-project.service.js";
import { restoreDatabase, snapshotDatabase } from "../../core/studio/local-backup.js";
import { sendMappedError } from "../errors.js";

export function createStudioRoutes(repos: Repositories, db: DatabaseSync): Router {
  const router = Router();
  const dbPath = db.location() || ":memory:";

  router.get("/studio/bootstrap", (req, res) => {
    void (async () => {
      try {
        const demo = await ensureDemoProject(repos);
        const requested = typeof req.query.projectId === "string" ? req.query.projectId : demo.project.id;
        const nav = studioNavPayload(repos, requested);
        res.json({
          success: true,
          data: {
            ...nav,
            demo,
            chapter: nav.chapters[0] || demo.chapter,
            dbPath,
          },
        });
      } catch (e: unknown) {
        sendMappedError(res, e);
      }
    })();
  });

  router.get("/studio/local", (_req, res) => {
    res.json({
      success: true,
      data: {
        dbPath,
        fileBacked: dbPath !== ":memory:" && fs.existsSync(dbPath),
      },
    });
  });

  router.get("/studio/backup", (_req, res) => {
    try {
      if (dbPath === ":memory:" || !fs.existsSync(dbPath)) {
        return res.status(400).json({ success: false, error: "No file database to back up" });
      }
      const dest = path.join(os.tmpdir(), `wsv2-backup-${randomUUID()}.db`);
      snapshotDatabase(db, dest);
      res.download(dest, path.basename(dbPath), () => { fs.rmSync(dest, { force: true }); });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  router.post("/studio/restore", raw({ type: "*/*", limit: "80mb" }), (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body)) return res.status(400).json({ success: false, error: "Upload a SQLite backup file" });
      const restored = restoreDatabase(db, req.body);
      res.json({
        success: true,
        data: { ...restored, restartRequired: false },
        message: "Backup restored. The previous database is saved in the recovery copy.",
      });
    } catch (e: unknown) {
      sendMappedError(res, e);
    }
  });

  return router;
}
