import { describe, expect, it } from "vitest";
import {
  busyActionLabel,
  facetLabel,
  phaseLabel,
  statusAriaLabel,
  statusIcon,
  toneFromLabel,
} from "../../src/ui/studio/statusDisplay.js";

describe("studio status display", () => {
  it("pairs pill text with a non-color icon and a screen-reader label", () => {
    expect(toneFromLabel("accepted")).toBe("ok");
    expect(toneFromLabel("Generating")).toBe("running");
    expect(statusIcon("running")).toBe("◐");
    expect(statusAriaLabel("Generation status", "Generating")).toBe("Generation status: Generating");
    expect(facetLabel("continuity")).toBe("Continuity");
    expect(phaseLabel("plan")).toBe("Plan");
  });

  it("keeps Saving and Generating… labels for busy actions", () => {
    expect(busyActionLabel("write", "Write draft")).toBe("Generating…");
    expect(busyActionLabel("save", "Save revision")).toBe("Saving");
    expect(busyActionLabel("commit-plan", "Commit plan")).toBe("Saving");
  });
});
