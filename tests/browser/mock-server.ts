import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";

const port = Number(process.env.PORT || 4173);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wsv2-browser-"));
const dbPath = path.join(dir, "browser.db");
process.env.DATABASE_PATH = dbPath;
process.env.DEFAULT_PROVIDER = "mock";

const [{ createApp }, { createRepositories }] = await Promise.all([
  import("../../src/server/app.js"),
  import("../../src/db/repositories/index.js"),
]);

const db = new DatabaseSync(dbPath);
initializeSchema(db, { dbPath });
const repos = createRepositories(db);
const project = repos.projects.createProject({ id: "browser-project", title: "Browser Novel", slug: "browser-novel" });
repos.projects.createStoryBible({
  project_id: project.id,
  premise: "A careful disciple discovers a living shard in the furnace district.",
  core_conflict: "Han Chen must hide the shard while surviving sect politics.",
  themes: ["craft", "trust"],
  tone_guidelines: "Measured translated cultivation register.",
  serialization_hooks: ["A new mystery each chapter"],
  forbidden_tropes: [],
});
const chapter = repos.chapters.createChapter({
  id: "browser-chapter",
  project_id: project.id,
  chapter_number: 1,
  title: "Browser Chapter",
  summary: "A chapter seeded for browser regression coverage.",
  beats: [{ id: "seed-beat", order: 1, instruction: "Open on the furnace district.", expected_characters: ["Han Chen"], target_words: 400 }],
  cliffhanger_hook: "The shard answers.",
  active_canon_ids: [],
  active_plot_thread_ids: [],
  status: "outlined",
});
repos.options.saveOptions(project.id, "beats", [{
  title: "Furnace District Discovery",
  summary: "Han Chen finds the shard beneath the furnace district.",
  payload: {
    title: "Furnace District Discovery",
    summary: "Han Chen finds the shard beneath the furnace district.",
    cliffhanger_hook: "The shard answers.",
    target_word_count: 1200,
    beats: [{ id: "candidate-beat", order: 1, instruction: "Search the furnace district for the shard.", expected_characters: ["Han Chen"], target_words: 600 }],
    active_canon_ids: [],
    active_plot_thread_ids: [],
  },
}], chapter.id);

const { app } = createApp({ db, provider: new MockProvider() });
const server = app.listen(port, "127.0.0.1", () => {
  console.log(`browser mock server listening on ${port}`);
});

const close = () => {
  server.close(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
};
process.on("SIGINT", close);
process.on("SIGTERM", close);
