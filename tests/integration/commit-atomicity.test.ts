import { describe, expect, it, vi } from "vitest";
import { createMemoryWorkflow } from "../helpers/workflow-fixture.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";

describe("authoritative commit atomicity", () => {
  it("rolls back projection, history, and option status if moving the revision pointer fails", () => {
    const { repos, close } = createMemoryWorkflow();
    try {
      const project = repos.projects.createProject({ title: "Atomic novel", slug: "atomic" });
      const option = repos.options.saveOptions(project.id, "character", [{
        title: "Han Chen", payload: { category: "character", name: "Han Chen" },
      }])[0]!;
      const pointer = vi.spyOn(repos.revisions, "setActivePointer").mockImplementationOnce(() => {
        throw new Error("Simulated pointer write failure");
      });
      const commit = new AuthoritativeCommitService(repos);
      expect(() => commit.commitOption(option.id)).toThrow(/pointer write failure/);
      expect(repos.canon.listEntities(project.id)).toHaveLength(0);
      expect(repos.options.getOption(option.id)).toMatchObject({ status: "active", is_selected: false });
      pointer.mockRestore();
      const result = commit.commitOption(option.id);
      expect(repos.revisions.listForTarget("canon_entity", result.revision.target_id)).toHaveLength(1);
      expect(result.revision.parent_revision_id).toBeNull();
      expect(result.option.status).toBe("committed");
    } finally { close(); }
  });

  it("rolls back an existing canon edit when appending history fails", () => {
    const { repos, close } = createMemoryWorkflow();
    try {
      const project = repos.projects.createProject({ title: "Atomic edit", slug: "atomic-edit" });
      const commit = new AuthoritativeCommitService(repos);
      const revision = commit.commitCanonPayload(project.id, { category: "character", name: "Han Chen", status: "alive" });
      const original = repos.canon.getEntity(revision.target_id);
      vi.spyOn(repos.revisions, "append").mockImplementationOnce(() => { throw new Error("Simulated history failure"); });
      expect(() => commit.editCanon(revision.target_id, { status: "dead" })).toThrow(/history failure/);
      expect(repos.canon.getEntity(revision.target_id)).toEqual(original);
      expect(repos.revisions.listForTarget("canon_entity", revision.target_id)).toHaveLength(1);
    } finally { close(); }
  });

  it("rolls back premise title and active bible changes if final option commit fails", async () => {
    const { repos, provider, close } = createMemoryWorkflow();
    try {
      const project = repos.projects.createProject({ title: "Original title", slug: "premise-rollback" });
      const manager = new StoryBibleManager(repos, provider);
      const [option] = await manager.generatePremiseOptions(project.id);
      vi.spyOn(repos.options, "markCommitted").mockImplementationOnce(() => { throw new Error("Simulated option failure"); });
      expect(() => manager.commitPremiseOption(project.id, option!.id)).toThrow(/option failure/);
      expect(repos.projects.getProject(project.id)?.title).toBe("Original title");
      expect(repos.projects.getActiveStoryBible(project.id)).toBeNull();
      expect(repos.options.getOption(option!.id)?.status).toBe("active");
    } finally { close(); }
  });
});
