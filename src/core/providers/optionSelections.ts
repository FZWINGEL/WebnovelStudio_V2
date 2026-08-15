import type {
  ProviderOptionDescriptor,
  ProviderOptionSelection,
  SelectProviderOptionDescriptor,
} from "./types.js";

export function getRawSelectionValue(
  selections: ReadonlyArray<ProviderOptionSelection> | null | undefined,
  id: string,
): string | boolean | undefined {
  const match = selections?.find((selection) => selection.id === id);
  return match?.value;
}

export function getOptionString(
  selections: ReadonlyArray<ProviderOptionSelection> | null | undefined,
  id: string,
): string | undefined {
  const value = getRawSelectionValue(selections, id);
  return typeof value === "string" ? value : undefined;
}

export function getOptionBoolean(
  selections: ReadonlyArray<ProviderOptionSelection> | null | undefined,
  id: string,
): boolean | undefined {
  const value = getRawSelectionValue(selections, id);
  return typeof value === "boolean" ? value : undefined;
}

export function getProviderOptionCurrentValue(
  descriptor: ProviderOptionDescriptor | null | undefined,
): string | boolean | undefined {
  if (!descriptor) return undefined;
  if (descriptor.type === "boolean") return descriptor.currentValue;
  if (descriptor.currentValue) return descriptor.currentValue;
  return descriptor.options.find((option) => option.isDefault)?.id;
}

export function getProviderOptionCurrentLabel(
  descriptor: ProviderOptionDescriptor | null | undefined,
): string | undefined {
  if (!descriptor) return undefined;
  if (descriptor.type === "boolean") {
    if (typeof descriptor.currentValue !== "boolean") return undefined;
    return descriptor.currentValue ? "On" : "Off";
  }
  const currentValue = getProviderOptionCurrentValue(descriptor);
  if (typeof currentValue !== "string") return undefined;
  return descriptor.options.find((option) => option.id === currentValue)?.label;
}

export function withDescriptorCurrentValue(
  descriptor: ProviderOptionDescriptor,
  currentValue: string | boolean | undefined,
): ProviderOptionDescriptor {
  if (descriptor.type === "boolean") {
    return typeof currentValue === "boolean" ? { ...descriptor, currentValue } : { ...descriptor };
  }
  return typeof currentValue === "string" ? { ...descriptor, currentValue } : { ...descriptor };
}

export function applySelectionsToDescriptors(
  descriptors: ReadonlyArray<ProviderOptionDescriptor> | undefined,
  selections: ReadonlyArray<ProviderOptionSelection> | null | undefined,
): ProviderOptionDescriptor[] {
  return (descriptors ?? []).map((descriptor) =>
    withDescriptorCurrentValue(
      descriptor,
      getRawSelectionValue(selections, descriptor.id) ?? descriptor.currentValue,
    ),
  );
}

export function buildSelectionsFromDescriptors(
  descriptors: ReadonlyArray<ProviderOptionDescriptor> | null | undefined,
): ProviderOptionSelection[] {
  const next: ProviderOptionSelection[] = [];
  for (const descriptor of descriptors ?? []) {
    const value = getProviderOptionCurrentValue(descriptor);
    if (typeof value === "string" || typeof value === "boolean") {
      next.push({ id: descriptor.id, value });
    }
  }
  return next;
}

export function reconcileOptionSelections(
  descriptors: ReadonlyArray<ProviderOptionDescriptor> | undefined,
  previous: ReadonlyArray<ProviderOptionSelection> | undefined,
): ProviderOptionSelection[] {
  const next = buildSelectionsFromDescriptors(descriptors);
  if (!previous || previous.length === 0) return next;
  return next.map((selection) => {
    const descriptor = descriptors?.find((item) => item.id === selection.id);
    const prior = previous.find((item) => item.id === selection.id);
    if (!descriptor || !prior) return selection;
    if (descriptor.type === "boolean" && typeof prior.value === "boolean") {
      return { id: selection.id, value: prior.value };
    }
    if (
      descriptor.type === "select" &&
      typeof prior.value === "string" &&
      descriptor.options.some((option) => option.id === prior.value)
    ) {
      return { id: selection.id, value: prior.value };
    }
    return selection;
  });
}

export function reasoningEffortFromSelections(
  selections: ReadonlyArray<ProviderOptionSelection> | undefined,
): string | undefined {
  return (
    getOptionString(selections, "reasoningEffort") ??
    getOptionString(selections, "effort") ??
    getOptionString(selections, "reasoning")
  );
}

export function isSelectDescriptor(
  descriptor: ProviderOptionDescriptor,
): descriptor is SelectProviderOptionDescriptor {
  return descriptor.type === "select";
}
