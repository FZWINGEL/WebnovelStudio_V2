import { z } from "zod";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type ProviderFailureKind = "aborted" | "non_zero_exit" | "network" | "parse" | "unknown";

export interface ProviderFailure {
  kind: ProviderFailureKind;
  message: string;
  retryable: boolean;
  exitCode?: number;
  stdout?: string;
  /** Text emitted before a streaming provider failed. Kept separate from
   * stdout so HTTP adapters can expose the same recovery contract as CLIs. */
  partialText?: string;
  stderr?: string;
}

export class ProviderError extends Error {
  readonly failure: ProviderFailure;

  constructor(failure: ProviderFailure, options?: { cause?: unknown }) {
    super(failure.message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "ProviderError";
    this.failure = failure;
  }
}

export interface CompletionOptions {
  model?: string;
  temperature?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  top_p?: number;
  stop?: string[];
  response_format?: { type: "json_object" };
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
  thinkingBudget?: number;
  optionSelections?: ProviderOptionSelection[];
  signal?: AbortSignal;
}

export interface StreamCallbacks {
  onToken?: (token: string) => void;
  onThinkingToken?: (token: string) => void;
  onError?: (err: Error) => void;
  onComplete?: (fullText: string) => void;
}

export interface ProviderCapabilities {
  readonly streaming: boolean;
  readonly structuredOutput: boolean;
  readonly extendedThinking: boolean;
  readonly reasoningModels: boolean;
}

export interface ProviderOptionChoice {
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
}

export interface SelectProviderOptionDescriptor {
  id: string;
  label: string;
  type: "select";
  options: ProviderOptionChoice[];
  currentValue?: string;
  promptInjectedValues?: string[];
}

export interface BooleanProviderOptionDescriptor {
  id: string;
  label: string;
  type: "boolean";
  currentValue?: boolean;
}

export type ProviderOptionDescriptor = SelectProviderOptionDescriptor | BooleanProviderOptionDescriptor;

export interface ProviderOptionSelection {
  id: string;
  value: string | boolean;
}

export interface DiscoveredModel {
  id: string;
  name: string;
  provider: string;
  contextWindow: number;
  supportsThinking: boolean;
  isReasoningModel: boolean;
  recommendedFor: Array<"planning" | "drafting" | "audit" | "fast">;
  isLegacy?: boolean;
  isDefault?: boolean;
  subProvider?: string;
  optionDescriptors?: ProviderOptionDescriptor[];
}

export interface ModelProvider {
  name: string;
  generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string>;
  generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T>;
  streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string>;
  listModels?(): Promise<DiscoveredModel[]>;
}
