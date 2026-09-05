import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions, StreamCallbacks } from "./types.js";
import { parseLenientJson } from "./json.extractor.js";
import { ProviderError } from "./types.js";

export class GeminiProvider implements ModelProvider {
  name: string = "gemini";

  constructor(
    private apiKey?: string,
    private baseUrl: string = "https://generativelanguage.googleapis.com/v1beta"
  ) {}

  private getUrl(model: string, action: string = "generateContent"): string {
    if (!this.apiKey) {
      throw new Error("Gemini API key is missing. Set GEMINI_API_KEY environment variable.");
    }
    return `${this.baseUrl}/models/${model}:${action}?key=${this.apiKey}`;
  }

  async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    const model = options?.model || "gemini-3.7-flash";
    const url = this.getUrl(model, "generateContent");

    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const generationConfig: Record<string, unknown> = {
      temperature: options?.temperature ?? 0.7,
      maxOutputTokens: options?.max_tokens || options?.max_completion_tokens,
    };

    if (options?.thinkingBudget !== undefined) {
      generationConfig.thinkingConfig = {
        thinkingBudget: options.thinkingBudget,
      };
    }

    const body = {
      contents,
      generationConfig,
    };

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini API error [${response.status}]: ${errText}`);
    }

    const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }

  async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    const model = options?.model || "gemini-3.7-flash";
    const url = this.getUrl(model, "generateContent");

    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const generationConfig: Record<string, unknown> = {
      temperature: options?.temperature ?? 0.7,
      maxOutputTokens: options?.max_tokens || options?.max_completion_tokens,
      responseMimeType: "application/json",
    };

    if (options?.thinkingBudget !== undefined) {
      generationConfig.thinkingConfig = {
        thinkingBudget: options.thinkingBudget,
      };
    }

    const body = {
      contents,
      generationConfig,
    };

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini API error [${response.status}]: ${errText}`);
    }

    const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = parseLenientJson(rawText);
    return schema.parse(parsed);
  }

  async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    const model = options?.model || "gemini-3.7-flash";
    const url = this.getUrl(model, "streamGenerateContent") + "&alt=sse";

    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const generationConfig: Record<string, unknown> = {
      temperature: options?.temperature ?? 0.7,
      maxOutputTokens: options?.max_tokens || options?.max_completion_tokens,
    };

    if (options?.thinkingBudget !== undefined) {
      generationConfig.thinkingConfig = {
        thinkingBudget: options.thinkingBudget,
      };
    }

    const body = {
      contents,
      generationConfig,
    };

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      const err = new Error(`Gemini streaming error [${response.status}]: ${errText}`);
      callbacks.onError?.(err);
      throw err;
    }

    if (!response.body) {
      throw new Error("No response body from Gemini stream");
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
          if (trimmed.startsWith("data: ")) {
            try {
              const json = JSON.parse(trimmed.slice(6));
              const token = json.candidates?.[0]?.content?.parts?.[0]?.text;
              if (token) {
                fullText += token;
                callbacks.onToken?.(token);
              }
            } catch {
              // Ignore partial JSON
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

  async listModels(): Promise<import("./types.js").DiscoveredModel[]> {
    if (!this.apiKey) {
      return [];
    }

    try {
      const url = `${this.baseUrl}/models?key=${this.apiKey}`;
      const response = await fetch(url);

      if (!response.ok) {
        return [];
      }

      const data = await response.json() as {
        models?: Array<{
          name: string;
          displayName?: string;
          inputTokenLimit?: number;
          supportedGenerationMethods?: string[];
        }>;
      };

      return (data.models || [])
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => {
          const rawId = m.name.replace(/^models\//, "");
          const isFlash = rawId.includes("flash");
          const isThinking = rawId.includes("thinking");

          return {
            id: rawId,
            name: m.displayName || rawId,
            provider: "gemini",
            contextWindow: m.inputTokenLimit || 2097152,
            supportsThinking: isThinking,
            isReasoningModel: isThinking,
            recommendedFor: isFlash ? ["fast", "drafting"] : ["planning", "drafting", "audit"],
          };
        });
    } catch {
      return [];
    }
  }
}
