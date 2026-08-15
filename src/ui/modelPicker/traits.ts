import type { ProviderOptionDescriptor, ProviderOptionSelection } from "../../core/providers/types.js";
import {
  applySelectionsToDescriptors,
  getProviderOptionCurrentLabel,
  getProviderOptionCurrentValue,
  isSelectDescriptor,
} from "../../core/providers/optionSelections.js";

export function getSelectedTraits(input: {
  provider: string;
  descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  prompt?: string;
  allowPromptInjectedEffort?: boolean;
}) {
  const descriptors = input.descriptors;
  const selectDescriptors = descriptors.filter(isSelectDescriptor);
  const booleanDescriptors = descriptors.filter(
    (descriptor): descriptor is Extract<ProviderOptionDescriptor, { type: "boolean" }> =>
      descriptor.type === "boolean",
  );
  const primarySelectDescriptor = selectDescriptors[0] ?? null;
  const prompt = input.prompt ?? "";
  const allowPromptInjectedEffort = input.allowPromptInjectedEffort ?? true;
  const ultrathinkPromptControlled =
    allowPromptInjectedEffort &&
    (primarySelectDescriptor?.promptInjectedValues?.length ?? 0) > 0 &&
    isClaudeUltrathinkPrompt(prompt);
  const ultrathinkInBodyText =
    ultrathinkPromptControlled && isClaudeUltrathinkPrompt(prompt.replace(/^Ultrathink:\s*/i, ""));

  return {
    descriptors,
    selectDescriptors,
    booleanDescriptors,
    primarySelectDescriptor,
    ultrathinkPromptControlled,
    ultrathinkInBodyText,
    hasAnyControls: descriptors.length > 0,
  };
}

export function shouldRenderTraitsControls(
  descriptors: ReadonlyArray<ProviderOptionDescriptor> | undefined,
): boolean {
  return (descriptors?.length ?? 0) > 0;
}

export function isClaudeUltrathinkPrompt(prompt: string): boolean {
  return /\bultrathink\b/i.test(prompt);
}

export function applyClaudePromptEffortPrefix(prompt: string, effort: "ultrathink"): string {
  if (effort !== "ultrathink") return prompt;
  if (/^Ultrathink:\s*/i.test(prompt)) return prompt;
  return prompt.trim().length === 0 ? "Ultrathink:\n" : `Ultrathink:\n${prompt}`;
}

export function resolveDescriptors(
  descriptors: ReadonlyArray<ProviderOptionDescriptor> | undefined,
  selections: ReadonlyArray<ProviderOptionSelection> | undefined,
): ProviderOptionDescriptor[] {
  return applySelectionsToDescriptors(descriptors, selections);
}

export function buildTraitsTriggerDisplay(input: {
  provider: string;
  descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  primarySelectDescriptorId: string | null;
  ultrathinkPromptControlled: boolean;
}): { label: string; showFastModeIcon: boolean } {
  let hasFastMode = false;
  let fastModeEnabled = false;
  const labels: string[] = [];
  for (const descriptor of input.descriptors) {
    if (descriptor.id === "fastMode" && descriptor.type === "boolean") {
      hasFastMode = true;
      fastModeEnabled = descriptor.currentValue === true;
      continue;
    }
    if (input.provider === "codex" && descriptor.id === "serviceTier" && descriptor.type === "select") {
      const currentValue = getProviderOptionCurrentValue(descriptor);
      const fastTier = descriptor.options.find(({ label }) => label === "Fast");
      if (fastTier && (currentValue === "default" || currentValue === fastTier.id)) {
        hasFastMode = true;
        fastModeEnabled = currentValue === fastTier.id;
        continue;
      }
    }
    const label =
      input.ultrathinkPromptControlled && descriptor.id === input.primarySelectDescriptorId
        ? "Ultrathink"
        : descriptor.type === "boolean"
          ? `${descriptor.label} ${descriptor.currentValue === true ? "On" : "Off"}`
          : getProviderOptionCurrentLabel(descriptor);
    if (typeof label === "string" && label.length > 0) {
      labels.push(label);
    }
  }

  if (labels.length === 0 && hasFastMode) {
    return { label: fastModeEnabled ? "Fast" : "Normal", showFastModeIcon: false };
  }
  return { label: labels.join(" · "), showFastModeIcon: fastModeEnabled };
}

const TRAITS_POPOVER_GAP_PX = 6;
const TRAITS_POPOVER_MAX_PX = 320;

/** Place the traits menu in the remaining viewport, matching t3code's collision-aware MenuPopup. */
export function placeTraitsPopover(popover: HTMLElement, trigger: HTMLElement): void {
  const rect = trigger.getBoundingClientRect();
  const viewportHeight = typeof globalThis.innerHeight === "number" ? globalThis.innerHeight : 0;
  const spaceBelow = viewportHeight - rect.bottom - TRAITS_POPOVER_GAP_PX;
  const spaceAbove = rect.top - TRAITS_POPOVER_GAP_PX;
  const openDown = spaceBelow >= Math.min(TRAITS_POPOVER_MAX_PX, 180) || spaceBelow >= spaceAbove;
  const available = openDown ? spaceBelow : spaceAbove;
  popover.style.maxHeight = `${Math.max(96, Math.min(TRAITS_POPOVER_MAX_PX, available))}px`;
  if (openDown) {
    popover.style.top = `calc(100% + ${TRAITS_POPOVER_GAP_PX}px)`;
    popover.style.bottom = "auto";
  } else {
    popover.style.bottom = `calc(100% + ${TRAITS_POPOVER_GAP_PX}px)`;
    popover.style.top = "auto";
  }
}
