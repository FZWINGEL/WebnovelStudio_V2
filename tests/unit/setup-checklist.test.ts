import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories } from "../../src/db/repositories/index.js";
import { buildSetupChecklist } from "../../src/core/story/setup-checklist.js";

describe("Story Setup checklist", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
  });

  it("binds items to live project state and allows early desk with warnings", () => {
    const repos = createRepositories(db);
    const project = repos.projects.createProject({
      title: "Checklist Novel",
      slug: "checklist-novel",
      genre: "cultivation",
    });
    const empty = buildSetupChecklist(repos, project.id);
    expect(empty.ready).toBe(false);
    expect(empty.warnings.length).toBeGreaterThan(0);
    expect(empty.items.find((item) => item.id === "bible")?.done).toBe(false);

    repos.projects.createStoryBible({
      project_id: project.id,
      premise: "An apprentice hides a bronze shard in the slag pits of the outer sect.",
      core_conflict: "Elders want the shard for themselves and will kill to keep it secret.",
      themes: ["Secrecy"],
      tone_guidelines: "Measured and tactile",
    });
    repos.canon.createEntity({
      project_id: project.id,
      category: "character",
      name: "Han Chen",
      role: "Protagonist",
    });
    repos.canon.createEntity({
      project_id: project.id,
      category: "realm",
      name: "Qi Condensation",
    });
    repos.plot.createArc({
      project_id: project.id,
      arc_number: 1,
      title: "Slag Pits",
      summary: "The apprentice survives the first winter.",
      start_chapter: 1,
    });
    repos.projects.markTerminologyReviewed(project.id);

    const ready = buildSetupChecklist(repos, project.id);
    expect(ready.ready).toBe(true);
    expect(ready.warnings).toEqual([]);
    expect(ready.items.every((item) => item.done)).toBe(true);
  });

  it("does not require a progression model for literary genre", () => {
    const repos = createRepositories(db);
    const project = repos.projects.createProject({
      title: "Literary",
      slug: "literary",
      genre: "literary",
    });
    const checklist = buildSetupChecklist(repos, project.id);
    expect(checklist.items.find((item) => item.id === "progression")?.applicable).toBe(false);
    expect(checklist.items.find((item) => item.id === "progression")?.done).toBe(true);
  });
});
