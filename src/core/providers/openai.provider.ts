import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions, StreamCallbacks } from "./types.js";
import { ProviderError } from "./types.js";
import { parseLenientJson } from "./json.extractor.js";

export class OpenAIProvider implements ModelProvider {
  name: string = "openai";

  constructor(
    protected apiKey?: string,
    protected baseUrl: string = "https://api.openai.com/v1"
  ) {}

  protected getAuthHeader(): Record<string, string> {
    if (!this.apiKey) {
      throw new Error("OpenAI API key is missing. Set OPENAI_API_KEY environment variable.");
    }
    return {
      "Authorization": `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  protected isReasoningModel(model: string): boolean {
    const m = model.toLowerCase();
    return m.startsWith("o1") || m.startsWith("o3") || m.includes("o1-") || m.includes("o3-");
  }

  async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    const url = `${this.baseUrl}/chat/completions`;
    const model = options?.model || "gpt-5.6";
    const isReasoning = this.isReasoningModel(model);

    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    };

    if (isReasoning) {
      // o-series models require max_completion_tokens and reasoning_effort
      body.max_completion_tokens = options?.max_completion_tokens || options?.max_tokens || 4096;
      if (options?.reasoningEffort) {
        body.reasoning_effort = options.reasoningEffort;
      }
      // Note: temperature is not supported on o1/o3-mini
    } else {
      body.temperature = options?.temperature ?? 0.7;
      if (options?.max_completion_tokens) {
        body.max_completion_tokens = options.max_completion_tokens;
      } else if (options?.max_tokens) {
        body.max_tokens = options.max_tokens;
      }
      if (options?.top_p !== undefined) body.top_p = options.top_p;
      if (options?.stop) body.stop = options.stop;
    }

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
      throw new Error(`OpenAI API error [${response.status}]: ${errText}`);
    }

    const data = await response.json() as { choices: Array<{ message: { content: string } }> };
    return data.choices[0]?.message?.content || "";
  }

  async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    const systemPromptAddition = "\n\nCRITICAL: Respond ONLY with a valid JSON object matching the expected schema. Do not enclose in markdown blocks or add commentary.";
    const updatedMessages = [...messages];
    const lastMsg = updatedMessages[updatedMessages.length - 1];
    if (lastMsg) {
      updatedMessages[updatedMessages.length - 1] = {
        ...lastMsg,
        content: lastMsg.content + systemPromptAddition,
      };
    }

    const rawText = await this.generateText(updatedMessages, {
      ...options,
      response_format: { type: "json_object" },
    });

    const parsed = parseLenientJson(rawText);
    return schema.parse(parsed);
  }

  async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    const url = `${this.baseUrl}/chat/completions`;
    const model = options?.model || "gpt-5.6";
    const isReasoning = this.isReasoningModel(model);

    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      stream: true,
    };

    if (isReasoning) {
      body.max_completion_tokens = options?.max_completion_tokens || options?.max_tokens || 4096;
      if (options?.reasoningEffort) {
        body.reasoning_effort = options.reasoningEffort;
      }
    } else {
      body.temperature = options?.temperature ?? 0.7;
      if (options?.max_completion_tokens) {
        body.max_completion_tokens = options.max_completion_tokens;
      } else if (options?.max_tokens) {
        body.max_tokens = options.max_tokens;
      }
    }

    const response = await fetch(url, {
      method: "POST",
      headers: this.getAuthHeader(),
      body: JSON.stringify(body),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      const err = new Error(`OpenAI API streaming error [${response.status}]: ${errText}`);
      callbacks.onError?.(err);
      throw err;
    }

    if (!response.body) {
      throw new Error("No response body received from OpenAI stream");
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
              const token = json.choices?.[0]?.delta?.content;
              if (token) {
                fullText += token;
                callbacks.onToken?.(token);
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

      const data = await response.json() as { data: Array<{ id: string }> };
      const chatModels = (data.data || [])
        .filter((m) => {
          const id = m.id.toLowerCase();
          return (
            (id.includes("gpt") || id.startsWith("o1") || id.startsWith("o3")) &&
            !id.includes("audio") &&
            !id.includes("realtime") &&
            !id.includes("embedding") &&
            !id.includes("whisper") &&
            !id.includes("tts") &&
            !id.includes("dall-e")
          );
        })
        .map((m) => {
          const isReasoning = this.isReasoningModel(m.id);
          const isMini = m.id.toLowerCase().includes("mini");
          const recommended: Array<"planning" | "drafting" | "audit" | "fast"> = isReasoning
            ? ["planning", "audit"]
            : isMini
            ? ["fast", "audit"]
            : ["drafting", "planning"];

          return {
            id: m.id,
            name: m.id,
            provider: "openai",
            contextWindow: isReasoning ? 200000 : 128000,
            supportsThinking: isReasoning,
            isReasoningModel: isReasoning,
            recommendedFor: recommended,
          };
        });

      return chatModels;
    } catch {
      return [];
    }
  }
}
