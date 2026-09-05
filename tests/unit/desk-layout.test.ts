import { describe, expect, it } from "vitest";
import {
  deskRootClass,
  loadDeskChrome,
  persistDeskChrome,
  shouldAutoCollapseEvidence,
} from "../../src/ui/studio/deskLayout.js";
import { canonCards, runCards, threadCards } from "../../src/ui/studio/inspectCards.js";

describe("desk chrome and inspect cards", () => {
  it("auto-collapses evidence below 1366 without discarding focus state", () => {
    expect(shouldAutoCollapseEvidence(1365)).toBe(true);
    expect(shouldAutoCollapseEvidence(1366)).toBe(false);
    const storage = new Map<string, string>();
    const api = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
    };
    persistDeskChrome({ evidenceCollapsed: true, focusMode: true, userPinnedEvidence: true }, api);
    const chrome = loadDeskChrome(api, 1600);
    expect(chrome.focusMode).toBe(true);
    expect(chrome.evidenceCollapsed).toBe(true);
    expect(deskRootClass({ evidenceCollapsed: true, focusMode: false })).toContain("is-evidence-collapsed");
  });

  it("renders canon, threads, and prior runs as cards instead of raw JSON", () => {
    expect(canonCards([{ id: "c1", name: "Han Chen", category: "character", status: "alive", role: "protagonist" }])).toEqual([
      { id: "c1", title: "Han Chen", meta: "character · alive · protagonist", detail: "" },
    ]);
    expect(threadCards([{ id: "t1", title: "Sealed name", status: "open", category: "mystery", target_resolution_chapter: 235, description: "Who sealed it?" }])[0]?.meta).toContain("due ch.235");
    expect(runCards([{ sourceRunId: "run-1", isLatest: true, options: [{ title: "Beat sheet A" }] }])[0]?.title).toBe("Latest run");
  });
});
