import type { CompletionOptions, ModelProvider, ProviderOptionSelection } from "./types.js";
import type { PlanningCompletionOptions } from "./planning-generation.js";
import { providerRegistry } from "./registry.js";
import { reasoningEffortFromSelections } from "./optionSelections.js";

export interface GenerationRequest {
  runId?: string;
  provider?: string;
  model?: string;
  reasoningEffort?: CompletionOptions["reasoningEffort"];
  optionSelections?: ProviderOptionSelection[];
}

function asRecord(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

function readString(record: Record<string, unknown> | null, ...keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function readOptionSelections(record: Record<string, unknown> | null): ProviderOptionSelection[] | undefined {
  if (!record) return undefined;
  const raw = record.optionSelections ?? record.options;
  if (!Array.isArray(raw)) return undefined;
  const selections = raw.filter((item): item is ProviderOptionSelection => {
    if (!item || typeof item !== "object") return false;
    const id = (item as { id?: unknown }).id;
    const value = (item as { value?: unknown }).value;
    return typeof id === "string" && (typeof value === "string" || typeof value === "boolean");
  });
  return selections.length > 0 ? selections : undefined;
}

export function parseGenerationRequest(body: unknown): GenerationRequest {
  const record = asRecord(body);
  const optionSelections = readOptionSelections(record);
  const model = readString(record, "model", "modelName");
  const provider = readString(record, "provider");
  const reasoning =
    readString(record, "reasoningEffort") ?? reasoningEffortFromSelections(optionSelections);
  const reasoningEffort = reasoning as CompletionOptions["reasoningEffort"] | undefined;
  return {
    ...(readString(record, "runId") ? { runId: readString(record, "runId") } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(optionSelections ? { optionSelections } : {}),
  };
}

export function resolveGenerationProvider(request: GenerationRequest, fallback: ModelProvider): ModelProvider {
  if (!request.provider) return fallback;
  return providerRegistry.get(request.provider);
}

export function toCompletionOptions(request: GenerationRequest): PlanningCompletionOptions {
  return {
    ...(request.runId ? { runId: request.runId } : {}),
    ...(request.model ? { model: request.model } : {}),
    ...(request.reasoningEffort ? { reasoningEffort: request.reasoningEffort } : {}),
    ...(request.optionSelections ? { optionSelections: request.optionSelections } : {}),
  };
}

export function resolveGenerationInvocation(
  body: unknown,
  fallback: ModelProvider,
): {
  request: GenerationRequest;
  provider: ModelProvider;
  completion: PlanningCompletionOptions;
} {
  const request = parseGenerationRequest(body);
  return {
    request,
    provider: resolveGenerationProvider(request, fallback),
    completion: toCompletionOptions(request),
  };
}
