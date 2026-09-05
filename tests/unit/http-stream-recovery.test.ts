import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIProvider } from "../../src/core/providers/openai.provider.js";
import { AnthropicProvider } from "../../src/core/providers/anthropic.provider.js";
import { GeminiProvider } from "../../src/core/providers/gemini.provider.js";
import { OpenRouterProvider } from "../../src/core/providers/openrouter.provider.js";

describe("HTTP adapter stream recovery", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [new OpenAIProvider("fixture"), { choices: [{ delta: { content: "Saved prose prefix." } }] }],
    [new OpenRouterProvider("fixture"), { choices: [{ delta: { content: "Saved prose prefix." } }] }],
    [new AnthropicProvider("fixture"), { type: "content_block_delta", delta: { type: "text_delta", text: "Saved prose prefix." } }],
    [new GeminiProvider("fixture"), { candidates: [{ content: { parts: [{ text: "Saved prose prefix." }] } }] }],
  ] as const)("preserves text when %s encounters a reader failure", async (provider, event) => {
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({ done: false, value: new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`) })
        .mockRejectedValueOnce(new Error("Connection reset mid-stream")),
      releaseLock: vi.fn(),
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body: { getReader: () => reader } }));
    const onToken = vi.fn();
    const onError = vi.fn();
    await expect(provider.streamText([{ role: "user", content: "Draft a scene" }], { onToken, onError }))
      .rejects.toMatchObject({ name: "ProviderError", failure: { kind: "network", partialText: "Saved prose prefix." } });
    expect(onToken).toHaveBeenCalledWith("Saved prose prefix.");
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
