import type { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ContextReceipt, GenerationRun } from "../../db/repositories/draft.repo.js";
import type { CompletionOptions, ModelMessage, ModelProvider, StreamCallbacks } from "./types.js";
import { ProviderError } from "./types.js";
import { v4 as uuidv4 } from "uuid";
import { registerRunController, releaseRunController } from "../../server/run-controller.js";

export interface TrackedGenerationSetup {
  repos: Repositories;
  provider: ModelProvider;
  projectId: string;
  stage: string;
  referenceId?: string | null;
  runId?: string;
  /** A chapter receipt can be supplied when the stage has chapter context. */
  receipt?: {
    chapterId: string;
    planRevisionId?: string | null;
    canonRevisionSetHash?: string | null;
    termbaseRevisionSetHash?: string | null;
    sources?: unknown[];
  };
}

export interface TrackedGenerationRequest<T> extends TrackedGenerationSetup {
  messages: ModelMessage[];
  completion?: CompletionOptions;
  callbacks?: StreamCallbacks;
  invoke: (
    provider: ModelProvider,
    messages: ModelMessage[],
    completion: CompletionOptions,
    callbacks?: StreamCallbacks,
  ) => Promise<T>;
}

export interface TrackedGenerationResult<T> {
  run: GenerationRun;
  receipt: ContextReceipt | null;
  result: T | null;
  partialText: string;
  error: Error | null;
}

/**
 * Run a provider call with a durable run record established before the first
 * await. Planning callers can use the returned run.id as generation_options'
 * source_run_id; chapter callers may also supply a receipt description.
 */
export async function executeTrackedGeneration<T>(
  request: TrackedGenerationRequest<T>,
): Promise<TrackedGenerationResult<T>> {
  const completion = { temperature: 0.7, ...request.completion };
  const { signal: _signal, ...storedOptions } = completion;
  const receipt = request.receipt
    ? request.repos.runs.createReceipt({
        id: uuidv4(),
        project_id: request.projectId,
        chapter_id: request.receipt.chapterId,
        plan_revision_id: request.receipt.planRevisionId ?? null,
        canon_revision_set_hash: request.receipt.canonRevisionSetHash ?? null,
        termbase_revision_set_hash: request.receipt.termbaseRevisionSetHash ?? null,
        sources_json: request.receipt.sources ?? [],
        system_message: request.messages.find((m) => m.role === "system")?.content || "",
        user_message: request.messages.filter((m) => m.role !== "system").map((m) => m.content).join("\n\n"),
        provider_options: storedOptions,
      })
    : null;
  const run = request.repos.runs.createRun({
    id: request.runId,
    project_id: request.projectId,
    stage: request.stage,
    reference_id: request.referenceId ?? null,
    context_receipt_id: receipt?.id ?? null,
    frozen_request: {
      messages: request.messages,
      ...storedOptions,
    },
    provider: request.provider.name,
    model: typeof completion.model === "string" ? completion.model : request.provider.name,
    options: storedOptions,
    status: "running",
  });
  const controller = registerRunController(run.id);
  const callerSignal = request.completion?.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  else callerSignal?.addEventListener("abort", onCallerAbort, { once: true });

  let partialText = "";
  let result: T | null = null;
  let error: Error | null = null;
  const callbacks = request.callbacks
    ? {
        ...request.callbacks,
        onToken: (token: string) => {
          partialText += token;
          request.callbacks?.onToken?.(token);
        },
      }
    : undefined;
  try {
    try {
      // The caller's invoke function chooses generateText, streamText, or
      // generateStructured. callbacks are exposed through the completion only
      // for providers that use an explicit stream callback argument.
      result = await request.invoke(
        request.provider,
        request.messages,
        { ...completion, signal: controller.signal },
        callbacks,
      );
    } catch (caught: unknown) {
      error = caught instanceof Error ? caught : new Error(String(caught));
      if (caught instanceof ProviderError) partialText ||= caught.failure.partialText || caught.failure.stdout || "";
    }

    const current = request.repos.runs.getRun(run.id);
    const cancelled = Boolean(current?.cancel_requested_at || controller.signal.aborted || request.completion?.signal?.aborted);
    request.repos.runs.updateStatus(run.id, cancelled ? "cancelled" : error ? "failed" : "completed", {
      error: error?.message ?? null,
      completed: true,
    });
    return {
      run: request.repos.runs.getRun(run.id)!,
      receipt,
      result,
      partialText,
      error,
    };
  } finally {
    callerSignal?.removeEventListener("abort", onCallerAbort);
    releaseRunController(run.id);
  }
}

export function requireTrackedSuccess<T>(tracked: TrackedGenerationResult<T>): T {
  if (tracked.run.status === "cancelled" || tracked.run.status === "failed" || tracked.run.status === "interrupted") {
    throw tracked.error || new Error(`Tracked generation ${tracked.run.status}`);
  }
  if (tracked.result === null) throw new Error("Tracked generation returned no result");
  return tracked.result;
}

/** Small factory for callers that want a reusable tracked executor. */
export function createTrackedProvider(setup: TrackedGenerationSetup) {
  return {
    provider: setup.provider,
    execute<T>(request: Omit<TrackedGenerationRequest<T>, keyof TrackedGenerationSetup>): Promise<TrackedGenerationResult<T>> {
      return executeTrackedGeneration({ ...setup, ...request });
    },
    async generateStructured<T>(
      messages: ModelMessage[],
      schema: z.ZodType<T>,
      completion?: CompletionOptions,
    ): Promise<TrackedGenerationResult<T>> {
      return executeTrackedGeneration({
        ...setup,
        messages,
        completion,
        invoke: (provider, input, options) => provider.generateStructured(input, schema, options),
      });
    },
    async generateText(
      messages: ModelMessage[],
      completion?: CompletionOptions,
    ): Promise<TrackedGenerationResult<string>> {
      return executeTrackedGeneration({
        ...setup,
        messages,
        completion,
        invoke: (provider, input, options) => provider.generateText(input, options),
      });
    },
    async streamText(
      messages: ModelMessage[],
      callbacks: StreamCallbacks,
      completion?: CompletionOptions,
    ): Promise<TrackedGenerationResult<string>> {
      return executeTrackedGeneration({
        ...setup,
        messages,
        completion,
        callbacks,
        invoke: (provider, input, options, innerCallbacks) => provider.streamText(input, innerCallbacks || {}, options),
      });
    },
  };
}
