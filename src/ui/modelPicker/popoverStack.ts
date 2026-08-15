const PICKER_SURFACE_Z_BASE = 10_000;
let nextLayer = PICKER_SURFACE_Z_BASE;

export function nextPickerSurfaceLayer(): number {
  nextLayer += 1;
  return nextLayer;
}

/** Raise a model/traits picker wrapper so its popover stacks above the other. */
export function bringPickerSurfaceToFront(root: HTMLElement | null | undefined): number {
  const layer = nextPickerSurfaceLayer();
  if (root) root.style.zIndex = String(layer);
  return layer;
}

export function resetPickerSurfaceStackForTests(): void {
  nextLayer = PICKER_SURFACE_Z_BASE;
}
