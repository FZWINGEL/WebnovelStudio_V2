import { describe, expect, it } from "vitest";
import type { ProviderOptionDescriptor } from "../../src/core/providers/types.js";
import { buildTraitsTriggerDisplay, placeTraitsPopover } from "../../src/ui/modelPicker/traits.js";

function selectDescriptor(
  id: string,
  options: ReadonlyArray<{ id: string; label: string; isDefault?: boolean }>,
  currentValue: string,
): Extract<ProviderOptionDescriptor, { type: "select" }> {
  return { id, label: id, type: "select", options: [...options], currentValue };
}

function fastModeDescriptor(
  currentValue: boolean,
): Extract<ProviderOptionDescriptor, { type: "boolean" }> {
  return { id: "fastMode", label: "Fast Mode", type: "boolean", currentValue };
}

const EFFORT = selectDescriptor(
  "reasoningEffort",
  [
    { id: "high", label: "High" },
    { id: "max", label: "Max" },
  ],
  "high",
);
const CONTEXT_WINDOW = selectDescriptor(
  "contextWindow",
  [
    { id: "200k", label: "200k" },
    { id: "1m", label: "1M" },
  ],
  "1m",
);

function display(descriptors: ReadonlyArray<ProviderOptionDescriptor>) {
  return buildTraitsTriggerDisplay({
    provider: "codex",
    descriptors,
    primarySelectDescriptorId: "reasoningEffort",
    ultrathinkPromptControlled: false,
  });
}

describe("buildTraitsTriggerDisplay", () => {
  it("omits fast mode from the label entirely when it is off", () => {
    expect(display([EFFORT, fastModeDescriptor(false), CONTEXT_WINDOW])).toEqual({
      label: "High · 1M",
      showFastModeIcon: false,
    });
  });

  it("shows the bolt instead of a text label when fast mode is on", () => {
    expect(display([EFFORT, fastModeDescriptor(true), CONTEXT_WINDOW])).toEqual({
      label: "High · 1M",
      showFastModeIcon: true,
    });
  });

  it("renders Codex Standard and Fast service tiers as fast mode", () => {
    const serviceTier = selectDescriptor(
      "serviceTier",
      [
        { id: "default", label: "Standard", isDefault: true },
        { id: "priority", label: "Fast" },
      ],
      "default",
    );

    expect(display([EFFORT, serviceTier])).toEqual({
      label: "High",
      showFastModeIcon: false,
    });
    expect(display([EFFORT, { ...serviceTier, currentValue: "priority" }])).toEqual({
      label: "High",
      showFastModeIcon: true,
    });
  });

  it("keeps non-fastMode booleans as text labels", () => {
    const thinking: Extract<ProviderOptionDescriptor, { type: "boolean" }> = {
      id: "thinking",
      label: "Thinking",
      type: "boolean",
      currentValue: true,
    };
    expect(display([EFFORT, thinking])).toEqual({
      label: "High · Thinking On",
      showFastModeIcon: false,
    });
  });

  it("falls back to a text label when fast mode is the only trait", () => {
    expect(display([fastModeDescriptor(true)])).toEqual({
      label: "Fast",
      showFastModeIcon: false,
    });
    expect(display([fastModeDescriptor(false)])).toEqual({
      label: "Normal",
      showFastModeIcon: false,
    });
  });
});

describe("placeTraitsPopover", () => {
  function fakeTrigger(rect: { top: number; bottom: number }): HTMLElement {
    return {
      getBoundingClientRect: () =>
        ({
          top: rect.top,
          bottom: rect.bottom,
          left: 0,
          right: 120,
          width: 120,
          height: rect.bottom - rect.top,
          x: 0,
          y: rect.top,
          toJSON: () => ({}),
        }) as DOMRect,
      style: {},
    } as HTMLElement;
  }

  function fakePopover(): HTMLElement {
    return { style: { top: "", bottom: "", maxHeight: "" } } as HTMLElement;
  }

  it("opens downward when there is room below the trigger", () => {
    Object.defineProperty(globalThis, "innerHeight", { configurable: true, value: 900 });
    const popover = fakePopover();
    placeTraitsPopover(popover, fakeTrigger({ top: 80, bottom: 108 }));
    expect(popover.style.top).toContain("100%");
    expect(popover.style.bottom).toBe("auto");
  });

  it("opens upward when the trigger is near the bottom of the viewport", () => {
    Object.defineProperty(globalThis, "innerHeight", { configurable: true, value: 900 });
    const popover = fakePopover();
    placeTraitsPopover(popover, fakeTrigger({ top: 860, bottom: 888 }));
    expect(popover.style.bottom).toContain("100%");
    expect(popover.style.top).toBe("auto");
  });
});
