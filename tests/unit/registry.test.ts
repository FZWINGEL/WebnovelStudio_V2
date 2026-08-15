import { describe, it, expect } from "vitest";
import {
  extractJsonObject,
  extractJsonArray,
  parseLenientJson,
  providerRegistry,
  ProviderAdapterRegistry,
} from "../../src/core/providers/index.js";

describe("JSON Extractor & Provider Registry (t3code inspired)", () => {
  it("should extract pure JSON object surrounded by markdown and text", () => {
    const raw = `Here is the requested output:
\`\`\`json
{
  "name": "Han Li",
  "realm": "Qi Condensation",
  "details": { "level": 4 }
}
\`\`\`
Hope this helps!`;

    const extracted = extractJsonObject(raw);
    const parsed = JSON.parse(extracted);
    expect(parsed.name).toBe("Han Li");
    expect(parsed.details.level).toBe(4);
  });

  it("should extract JSON array correctly", () => {
    const raw = `Thoughts: The characters are:
[
  { "name": "Protagonist" },
  { "name": "Rival" }
]`;

    const extracted = extractJsonArray(raw);
    const parsed = JSON.parse(extracted);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(2);
    expect(parsed[0].name).toBe("Protagonist");
  });

  it("should parse lenient JSON cleanly", () => {
    const raw = "```json\n{\n  \"status\": \"success\"\n}\n```";
    const result = parseLenientJson<{ status: string }>(raw);
    expect(result.status).toBe("success");
  });

  it("should list registered CLI provider instances and resolve adapters with alias matching", () => {
    const registry = new ProviderAdapterRegistry();
    const instances = registry.listInstances();

    expect(instances.length).toBeGreaterThanOrEqual(6);
    expect(instances.some((i) => i.id === "claude")).toBe(true);
    expect(instances.some((i) => i.id === "codex")).toBe(true);
    expect(instances.some((i) => i.id === "cursor")).toBe(true);
    expect(instances.some((i) => i.id === "grok")).toBe(true);
    expect(instances.some((i) => i.id === "opencode")).toBe(true);
    expect(instances.some((i) => i.id === "mock")).toBe(true);

    // Test alias resolution
    const claudeAdapter = registry.get("claude-cli");
    expect(claudeAdapter.name).toBe("claude");

    const codexAdapter = registry.get("codex-cli");
    expect(codexAdapter.name).toBe("codex");

    const cursorAdapter = registry.get("cursor-cli");
    expect(cursorAdapter.name).toBe("cursor");
  });

  it("should discover selectable models for each CLI provider", async () => {
    const registry = new ProviderAdapterRegistry();
    const discovered = await registry.discoverModels();

    expect(discovered.claude).toBeDefined();
    expect(discovered.claude.some((m) => m.id === "claude-sonnet-5")).toBe(true);
    expect(discovered.claude.some((m) => m.id === "claude-3-7-sonnet")).toBe(false);

    expect(discovered.codex).toBeDefined();
    expect(discovered.codex.length).toBeGreaterThan(0);

    expect(discovered.cursor).toBeDefined();
    expect(discovered.cursor.length).toBeGreaterThan(0);

    expect(discovered.grok).toBeDefined();
    expect(discovered.grok.some((m) => m.id === "grok-build")).toBe(true);

    expect(discovered.opencode).toBeDefined();
    expect(discovered.opencode.length).toBeGreaterThan(0);

    expect(discovered.mock).toBeDefined();
    expect(discovered.mock.length).toBeGreaterThan(0);
  });
});
