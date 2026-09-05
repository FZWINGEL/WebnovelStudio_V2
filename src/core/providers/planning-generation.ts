import { randomUUID } from "node:crypto";
import type { Repositories } from "../../db/repositories/index.js";
import type { CompletionOptions, ModelProvider } from "./types.js";
import { ProviderError } from "./types.js";
import { createTrackedProvider, type TrackedGenerationResult } from "./tracked-generation.js";

export interface PlanningCompletionOptions extends CompletionOptions { runId?: string }

/** Attach the existing provider interface to one candidate batch and its exact request. */
export function planningProvider(
  repos: Repositories,
  provider: ModelProvider,
  projectId: string,
  stage: string,
  options?: PlanningCompletionOptions,
  referenceId?: string,
): { provider: ModelProvider; runId: string } {
  const { runId = randomUUID(), ...completion } = options || {};
  const tracked = createTrackedProvider({ repos, provider, projectId, stage, referenceId, runId });
  const unwrap = <T>(value: TrackedGenerationResult<T>): T => {
    if (value.run.status === "completed" && value.result !== null) return value.result;
    if (value.error instanceof ProviderError) throw value.error;
    throw new ProviderError({
      kind: value.run.status === "cancelled" ? "aborted" : "unknown",
      message: value.error?.message || "Generation cancelled",
      retryable: true,
      partialText: value.partialText,
    });
  };
  return {
    runId,
    provider: {
      name: provider.name,
      async generateStructured(messages, schema, supplied) {
        return unwrap(await tracked.generateStructured(messages, schema, { ...supplied, ...completion }));
      },
      async generateText(messages, supplied) {
        return unwrap(await tracked.generateText(messages, { ...supplied, ...completion }));
      },
      async streamText(messages, callbacks, supplied) {
        return unwrap(await tracked.streamText(messages, callbacks, { ...supplied, ...completion }));
      },
    },
  };
}
