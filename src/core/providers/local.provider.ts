import { OpenAIProvider } from "./openai.provider.js";
import type { ModelMessage, CompletionOptions, DiscoveredModel } from "./types.js";

export class LocalProvider extends OpenAIProvider {
  override name: string = "local";

  constructor(baseUrl: string = "http://127.0.0.1:11434/v1") {
    super("local-no-key", baseUrl);
  }

  protected override getAuthHeader(): Record<string, string> {
    return {
      "Authorization": "Bearer local",
      "Content-Type": "application/json",
    };
  }

  override async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    return super.generateText(messages, {
      model: options?.model || "llama-4-70b",
      ...options,
    });
  }

  override async listModels(): Promise<DiscoveredModel[]> {
    // 1. Try standard OpenAI /v1/models endpoint
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: this.getAuthHeader(),
      });
      if (response.ok) {
        const data = await response.json() as { data?: Array<{ id: string }> };
        if (data.data && data.data.length > 0) {
          return data.data.map((m) => {
            const isReasoning = m.id.includes("r1") || m.id.includes("r2") || m.id.includes("reasoning");
            return {
              id: m.id,
              name: `${m.id} (Local)`,
              provider: "local",
              contextWindow: 131072,
              supportsThinking: isReasoning,
              isReasoningModel: isReasoning,
              recommendedFor: isReasoning ? ["planning", "audit"] : ["drafting"],
            };
          });
        }
      }
    } catch {
      // Ignore and fallback
    }

    // 2. Try Ollama native tags endpoint (/api/tags)
    try {
      const ollamaRoot = this.baseUrl.replace(/\/v1\/?$/, "");
      const response = await fetch(`${ollamaRoot}/api/tags`);
      if (response.ok) {
        const data = await response.json() as { models?: Array<{ name: string }> };
        if (data.models && data.models.length > 0) {
          return data.models.map((m) => {
            const isReasoning = m.name.includes("r1") || m.name.includes("r2") || m.name.includes("reasoning");
            return {
              id: m.name,
              name: `${m.name} (Ollama)`,
              provider: "local",
              contextWindow: 131072,
              supportsThinking: isReasoning,
              isReasoningModel: isReasoning,
              recommendedFor: isReasoning ? ["planning", "audit"] : ["drafting"],
            };
          });
        }
      }
    } catch {
      // Ignore
    }

    return [];
  }
}
