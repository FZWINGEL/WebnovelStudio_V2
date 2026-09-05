import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions, StreamCallbacks } from "./types.js";
import { parseLenientJson } from "./json.extractor.js";
import { ProviderError } from "./types.js";

export class AnthropicProvider implements ModelProvider {
  name: string = "anthropic";

  constructor(
    private apiKey?: string,
    private baseUrl: string = "https://api.anthropic.com/v1"
  ) {}

  private getAuthHeader(): Record<string, string> {
    if (!this.apiKey) {
      throw new Error("Anthropic API key is missing. Set ANTHROPIC_API_KEY environment variable.");
    }
    return {
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    };
  }

  async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    const url = `${this.baseUrl}/messages`;
    const model = options?.model || "claude-5-sonnet";
    
    // Separate system message
    const systemMsg = messages.find((m) => m.role === "system")?.content;
    const conversation = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const maxTokens = options?.max_tokens || options?.max_completion_tokens || 4096;
    const body: Record<string, unknown> = {
      model,
      system: systemMsg,
      messages: conversation,
      max_tokens: maxTokens,
    };

    // Extended thinking mode for Claude 3.7
    if (options?.thinkingBudget && options.thinkingBudget >= 1024) {
      body.thinking = {
        type: "enabled",
        budget_tokens: options.thinkingBudget,
      };
      // Ensure max_tokens is greater than thinking budget
      if (maxTokens <= options.thinkingBudget) {
        body.max_tokens = options.thinkingBudget + 4096;
      }
    } else {
      body.temperature = options?.temperature ?? 0.7;
    }

    const response = await fetch(url, {
      method: "POST",
      headers: this.getAuthHeader(),
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Anthropic API error [${response.status}]: ${errText}`);
    }

    const data = await response.json() as { content: Array<{ type: string; text?: string; thinking?: string }> };
    const textBlock = data.content?.find((c) => c.type === "text");
    return textBlock?.text || "";
  }

  async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    const systemPromptAddition = "\n\nCRITICAL: Respond ONLY with a valid JSON object matching the requested schema. Do not enclose in backticks or add commentary.";
    const updatedMessages = messages.map((m) => {
      if (m.role === "system") {
        return { ...m, content: m.content + systemPromptAddition };
      }
      return m;
    });

    if (!updatedMessages.some((m) => m.role === "system")) {
      updatedMessages.unshift({ role: "system", content: systemPromptAddition.trim() });
    }

    const rawText = await this.generateText(updatedMessages, options);
    const parsed = parseLenientJson(rawText);
    return schema.parse(parsed);
  }

  async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    const url = `${this.baseUrl}/messages`;
    const model = options?.model || "claude-5-sonnet";
    const systemMsg = messages.find((m) => m.role === "system")?.content;
    const conversation = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const maxTokens = options?.max_tokens || options?.max_completion_tokens || 4096;
    const body: Record<string, unknown> = {
      model,
      system: systemMsg,
      messages: conversation,
      max_tokens: maxTokens,
      stream: true,
    };

    if (options?.thinkingBudget && options.thinkingBudget >= 1024) {
      body.thinking = {
        type: "enabled",
        budget_tokens: options.thinkingBudget,
      };
      if (maxTokens <= options.thinkingBudget) {
        body.max_tokens = options.thinkingBudget + 4096;
      }
    } else {
      body.temperature = options?.temperature ?? 0.7;
    }

    const response = await fetch(url, {
      method: "POST",
      headers: this.getAuthHeader(),
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      const err = new Error(`Anthropic API streaming error [${response.status}]: ${errText}`);
      callbacks.onError?.(err);
      throw err;
    }

    if (!response.body) {
      throw new Error("No response body from Anthropic stream");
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
              
              if (json.type === "content_block_delta") {
                // Handle thinking stream
                if (json.delta?.type === "thinking_delta" && json.delta?.thinking) {
                  callbacks.onThinkingToken?.(json.delta.thinking);
                }
                // Handle text stream
                if (json.delta?.type === "text_delta" && json.delta?.text) {
                  const token = json.delta.text;
                  fullText += token;
                  callbacks.onToken?.(token);
                }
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
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: this.getAuthHeader(),
      });

      if (!response.ok) {
        return [];
      }

      const data = await response.json() as { data: Array<{ id: string; display_name?: string }> };
      return (data.data || []).map((m) => {
        const isSonnet = m.id.includes("sonnet");
        const isOpus = m.id.includes("opus");
        const isHaiku = m.id.includes("haiku");
        const supportsThinking = isSonnet || isOpus;

        return {
          id: m.id,
          name: m.display_name || m.id,
          provider: "anthropic",
          contextWindow: isSonnet || isOpus ? 500000 : 200000,
          supportsThinking,
          isReasoningModel: supportsThinking,
          recommendedFor: isHaiku ? ["fast", "audit"] : ["planning", "drafting", "audit"],
        };
      });
    } catch {
      return [];
    }
  }
}
