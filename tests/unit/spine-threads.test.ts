import { describe, it, expect } from "vitest";
import { classifySpineThreads } from "../../src/core/chapter/spine-threads.js";
import type { PlotThread } from "../../src/core/models/index.js";

function thread(partial: Partial<PlotThread> & { id: string; title: string }): PlotThread {
  return {
    project_id: "p1",
    description: partial.description || partial.title,
    category: "mystery",
    status: "open",
    introduced_chapter: 1,
    ...partial,
  } as PlotThread;
}

describe("classifySpineThreads", () => {
  it("buckets overdue, due-soon, pinned, and recently resolved threads", () => {
    const buckets = classifySpineThreads([
      thread({ id: "overdue", title: "Overdue mystery", target_resolution_chapter: 4, status: "open" }),
      thread({ id: "due", title: "Due soon", target_resolution_chapter: 7, status: "open" }),
      thread({ id: "pinned", title: "This chapter", introduced_chapter: 6, status: "progressing" }),
      thread({ id: "resolved", title: "Just resolved", status: "resolved", resolved_in_chapter: 6 }),
      thread({ id: "old", title: "Old resolved", status: "resolved", resolved_in_chapter: 1 }),
      thread({ id: "dropped", title: "Dropped", status: "dropped", target_resolution_chapter: 3 }),
    ], 6);

    expect(buckets.overdue.map((t) => t.id)).toEqual(["overdue"]);
    expect(buckets.dueSoon.map((t) => t.id)).toEqual(["due"]);
    expect(buckets.pinned.map((t) => t.id)).toEqual(["pinned"]);
    expect(buckets.recentlyResolved.map((t) => t.id)).toEqual(["resolved"]);
  });

  it("does not list a due-soon thread as overdue", () => {
    const buckets = classifySpineThreads([
      thread({ id: "today", title: "Resolves this chapter", target_resolution_chapter: 2, status: "open" }),
    ], 2);
    expect(buckets.overdue).toHaveLength(0);
    expect(buckets.dueSoon.map((t) => t.id)).toEqual(["today"]);
  });
});
