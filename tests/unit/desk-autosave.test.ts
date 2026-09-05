import { describe, expect, it, vi } from "vitest";
import { createSequencedSaver } from "../../src/ui/chapterDesk/deskAutosave.js";

describe("createSequencedSaver", () => {
  it("debounces values and writes the newest value after an older request finishes", async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const saver = createSequencedSaver(async (value: string) => {
      writes.push(value);
      if (value === "first") await firstDone;
    }, 10);

    saver.schedule("first");
    await vi.advanceTimersByTimeAsync(10);
    saver.schedule("second");
    await vi.advanceTimersByTimeAsync(10);
    expect(writes).toEqual(["first"]);

    releaseFirst();
    await saver.flush();
    expect(writes).toEqual(["first", "second"]);
    vi.useRealTimers();
  });

  it("flushes pending edits immediately and cancels future work", async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    const saver = createSequencedSaver(async (value: string) => { writes.push(value); }, 100);

    saver.schedule("pending");
    await saver.flush();
    expect(writes).toEqual(["pending"]);
    saver.schedule("cancelled");
    saver.cancel();
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toEqual(["pending"]);
    vi.useRealTimers();
  });
});
