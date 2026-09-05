import type { ProviderOptionSelection } from "../../core/providers/types.js";
import type { ModelPickerSelection } from "../modelPicker/modelPickerState.js";

export const STUDIO_PROVIDER_KEY = "wsv2.provider";
export const STUDIO_MODEL_KEY = "wsv2.modelName";
export const STUDIO_OPTIONS_KEY = "wsv2.optionSelections";
export const STUDIO_DEFAULT_PROVIDER = "codex";
export const STUDIO_DEFAULT_MODEL = "gpt-5.6-luna";

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StudioModelSelection {
  provider: string;
  model: string;
  options: ProviderOptionSelection[];
  reasoningEffort?: ModelPickerSelection["reasoningEffort"];
}

function parseStoredOptions(raw: string | null): ProviderOptionSelection[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ProviderOptionSelection => {
      if (!item || typeof item !== "object") return false;
      const id = (item as { id?: unknown }).id;
      const value = (item as { value?: unknown }).value;
      return typeof id === "string" && (typeof value === "string" || typeof value === "boolean");
    });
  } catch {
    return [];
  }
}

export function loadStudioModelSelection(storage: Pick<KeyValueStorage, "getItem">): StudioModelSelection {
  const provider = storage.getItem(STUDIO_PROVIDER_KEY)?.trim() || "";
  const model = storage.getItem(STUDIO_MODEL_KEY)?.trim() || "";
  const options = parseStoredOptions(storage.getItem(STUDIO_OPTIONS_KEY));
  if (!provider) {
    return { provider: STUDIO_DEFAULT_PROVIDER, model: STUDIO_DEFAULT_MODEL, options: [] };
  }
  return {
    provider,
    model: model || (provider === STUDIO_DEFAULT_PROVIDER ? STUDIO_DEFAULT_MODEL : model),
    options,
  };
}

export function persistStudioModelSelection(
  selection: StudioModelSelection | ModelPickerSelection,
  storage: Pick<KeyValueStorage, "setItem">,
): void {
  storage.setItem(STUDIO_PROVIDER_KEY, selection.provider);
  storage.setItem(STUDIO_MODEL_KEY, selection.model);
  storage.setItem(STUDIO_OPTIONS_KEY, JSON.stringify(selection.options || []));
}

export function toGenerationRequestBody(
  selection?: Partial<StudioModelSelection> | ModelPickerSelection | null,
): Record<string, unknown> {
  if (!selection) return {};
  const provider = selection.provider?.trim();
  const model = selection.model?.trim();
  const options = selection.options;
  const reasoningEffort = "reasoningEffort" in selection ? selection.reasoningEffort : undefined;
  return {
    ...(provider ? { provider } : {}),
    ...(model ? { model, modelName: model } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(options && options.length > 0 ? { optionSelections: options } : {}),
  };
}
