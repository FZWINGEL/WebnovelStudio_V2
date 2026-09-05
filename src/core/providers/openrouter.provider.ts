import { z } from "zod";
import { OpenAIProvider } from "./openai.provider.js";
import type { ModelMessage, CompletionOptions, StreamCallbacks } from "./types.js";
import { ProviderError } from "./types.js";

export class OpenRouterProvider extends OpenAIProvider {
  override name: string = "openrouter";

  constructor(apiKey?: string) {
    super(apiKey, "https://openrouter.ai/api/v1");
  }

  protected override getAuthHeader(): Record<string, string> {
    if (!this.apiKey) {
      throw new Error("OpenRouter API key is missing. Set OPENROUTER_API_KEY environment variable.");
    }
    return {
      "Authorization": `Bearer ${this.apiKey}`,
      "HTTP-Referer": "https://webnovelstudio.local",
      "X-Title": "WebnovelStudio V2",
      "Content-Type": "application/json",
    };
  }

  override async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    const url = `${this.baseUrl}/chat/completions`;
    const model = options?.model || "deepseek/deepseek-r1";

    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? 0.7,
      max_tokens: options?.max_tokens || options?.max_completion_tokens,
      include_reasoning: true, // Request reasoning tokens if available
    };

    if (options?.response_format) {
      body.response_format = options.response_format;
    }

    const response = await fetch(url, {
      method: "POST",
      headers: this.getAuthHeader(),
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenRouter API error [${response.status}]: ${errText}`);
    }

    const data = await response.json() as { choices: Array<{ message: { content: string; reasoning?: string } }> };
    return data.choices[0]?.message?.content || "";
  }

  override async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    const url = `${this.baseUrl}/chat/completions`;
    const model = options?.model || "deepseek/deepseek-r1";

    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? 0.7,
      max_tokens: options?.max_tokens || options?.max_completion_tokens,
      stream: true,
      include_reasoning: true,
    };

    const response = await fetch(url, {
      method: "POST",
      headers: this.getAuthHeader(),
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      const err = new Error(`OpenRouter API streaming error [${response.status}]: ${errText}`);
      callbacks.onError?.(err);
      throw err;
    }

    if (!response.body) {
      throw new Error("No response body received from OpenRouter stream");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = "";

    try {
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed === "data: [DONE]") continue;
          if (trimmed.startsWith("data: ")) {
            try {
              const json = JSON.parse(trimmed.slice(6));
              const delta = json.choices?.[0]?.delta;
              
              if (delta?.reasoning) {
                callbacks.onThinkingToken?.(delta.reasoning);
              }
              if (delta?.content) {
                fullText += delta.content;
                callbacks.onToken?.(delta.content);
              }
            } catch {
              // Ignore malformed chunk
            }
          }
        }
      }

      callbacks.onComplete?.(fullText);
      return fullText;
    } catch (err: unknown) {
      const cause = err instanceof Error ? err : new Error(String(err));
      const error = new ProviderError({
        kind: options?.signal?.aborted ? "aborted" : "network",
        message: cause.message,
        retryable: true,
        stdout: fullText,
        partialText: fullText,
      }, { cause });
      callbacks.onError?.(error);
      throw error;
    }
  }

  override async listModels(): Promise<import("./types.js").DiscoveredModel[]> {
    try {
      const response = await fetch("https://openrouter.ai/api/v1/models");
      if (!response.ok) return [];

      const data = await response.json() as {
        data: Array<{
          id: string;
          name: string;
          context_length?: number;
          description?: string;
        }>;
      };

      return (data.data || []).map((m) => {
        const isReasoning = m.id.includes("r1") || m.id.includes("r2") || m.id.includes("reasoning") || m.id.includes("thinking");
        return {
          id: m.id,
          name: m.name || m.id,
          provider: "openrouter",
          contextWindow: m.context_length || 128000,
          supportsThinking: isReasoning,
          isReasoningModel: isReasoning,
          recommendedFor: isReasoning ? ["planning", "audit"] : ["drafting", "fast"],
        };
      });
    } catch {
      return [];
    }
  }
}
