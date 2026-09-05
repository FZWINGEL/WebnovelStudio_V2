import type { ModelProvider } from "./types.js";
import { providerRegistry } from "./registry.js";

export * from "./types.js";
export * from "./json.extractor.js";
export * from "./optionSelections.js";
export * from "./generation-request.js";
export * from "./tracked-generation.js";
export * from "./modelCatalog.js";
export * from "./registry.js";
export * from "./mock.provider.js";
export * from "./openai.provider.js";
export * from "./anthropic.provider.js";
export * from "./gemini.provider.js";
export * from "./openrouter.provider.js";
export * from "./local.provider.js";
export * from "./cli/index.js";

export function getProvider(providerName?: string): ModelProvider {
  return providerRegistry.get(providerName);
}
