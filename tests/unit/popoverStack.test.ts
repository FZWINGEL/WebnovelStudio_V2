import { afterEach, describe, expect, it } from "vitest";
import {
  bringPickerSurfaceToFront,
  nextPickerSurfaceLayer,
  resetPickerSurfaceStackForTests,
} from "../../src/ui/modelPicker/popoverStack.js";

afterEach(() => {
  resetPickerSurfaceStackForTests();
});

describe("picker popover stacking", () => {
  it("raises the newest surface above the previous one", () => {
    const model = { style: { zIndex: "" } } as HTMLElement;
    const traits = { style: { zIndex: "" } } as HTMLElement;

    const first = bringPickerSurfaceToFront(model);
    const second = bringPickerSurfaceToFront(traits);
    const third = bringPickerSurfaceToFront(model);

    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(model.style.zIndex).toBe(String(third));
    expect(traits.style.zIndex).toBe(String(second));
  });

  it("keeps later layers strictly increasing even without an element", () => {
    expect(nextPickerSurfaceLayer()).toBeLessThan(nextPickerSurfaceLayer());
  });
});
