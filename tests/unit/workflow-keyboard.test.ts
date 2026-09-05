import { describe, expect, it } from "vitest";
import { handleWorkflowKey } from "../../src/ui/workflowKeyboard.js";

function key(partial: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return {
    key: partial.key,
    altKey: Boolean(partial.altKey),
    ctrlKey: Boolean(partial.ctrlKey),
    metaKey: Boolean(partial.metaKey),
    shiftKey: Boolean(partial.shiftKey),
    preventDefault() {},
    target: partial.target ?? { tagName: "DIV" },
  } as KeyboardEvent;
}

describe("workflow keyboard grammar", () => {
  it("focuses with arrows and Alt+1-9 without committing", () => {
    const calls: string[] = [];
    handleWorkflowKey(key({ key: "ArrowDown" }), { focusNextCandidate: () => calls.push("next"), commitFocused: () => calls.push("commit") });
    handleWorkflowKey(key({ key: "1", altKey: true }), { focusCandidateAt: (i) => calls.push(`focus:${i}`), commitFocused: () => calls.push("commit") });
    expect(calls).toEqual(["next", "focus:0"]);
  });

  it("commits only with Ctrl/Meta+Enter", () => {
    const calls: string[] = [];
    handleWorkflowKey(key({ key: "Enter" }), { commitFocused: () => calls.push("commit") });
    handleWorkflowKey(key({ key: "Enter", ctrlKey: true }), { commitFocused: () => calls.push("commit") });
    expect(calls).toEqual(["commit"]);
  });

  it("regenerates with Alt+R and closes overlays with Escape without stopping generation", () => {
    const calls: string[] = [];
    handleWorkflowKey(key({ key: "r", altKey: true }), { regenerate: () => calls.push("regen"), stop: () => calls.push("stop") });
    handleWorkflowKey(key({ key: "Escape" }), { generating: true, closeOverlay: () => calls.push("overlay"), stop: () => calls.push("stop") });
    expect(calls).toEqual(["regen", "overlay"]);
  });
});
