import { describe, expect, it } from "vitest";
import {
  applyCodexLunaStandardDefaults,
  applyPreferredCodexDefault,
  claudeCatalogForVersion,
  CLAUDE_MODEL_CATALOG,
  CODEX_MODEL_CATALOG,
  CURRENT_CLAUDE_MODELS,
  CURRENT_CODEX_MODELS,
} from "../../src/core/providers/modelCatalog.js";
import { parseOpenCodeAgentListCli, parseOpenCodeModelsCli } from "../../src/core/providers/cli/discover.js";

describe("t3code model catalogs", () => {
  it("keeps Claude on the current fable/opus/sonnet 5 set plus version-gated legacy rows", () => {
    expect([...CURRENT_CLAUDE_MODELS].sort()).toEqual(["claude-fable-5", "claude-opus-5", "claude-sonnet-5"].sort());
    expect(CLAUDE_MODEL_CATALOG.some((model) => model.id === "claude-3-7-sonnet")).toBe(false);
    expect(CLAUDE_MODEL_CATALOG.find((model) => model.id === "claude-sonnet-5")?.optionDescriptors?.some((d) => d.id === "effort")).toBe(true);
    expect(CLAUDE_MODEL_CATALOG.find((model) => model.id === "claude-haiku-4-5")?.optionDescriptors?.some((d) => d.id === "thinking")).toBe(true);
  });

  it("hides Opus 5 / Fable 5 / Opus 4.8 / Opus 4.7 until the Claude CLI is new enough", () => {
    const unknown = claudeCatalogForVersion(null).map((model) => model.id);
    expect(unknown).toContain("claude-sonnet-5");
    expect(unknown).not.toContain("claude-opus-5");
    expect(unknown).not.toContain("claude-fable-5");
    expect(unknown).not.toContain("claude-opus-4-8");
    expect(unknown).not.toContain("claude-opus-4-7");

    const current = claudeCatalogForVersion("2.1.219").map((model) => model.id);
    expect(current).toContain("claude-opus-5");
    expect(current).toContain("claude-fable-5");
    expect(current).toContain("claude-opus-4-8");
    expect(current).toContain("claude-opus-4-7");
  });

  it("uses the current Codex luna/terra/sol set as the offline fallback", () => {
    expect([...CURRENT_CODEX_MODELS].sort()).toEqual(["gpt-5.6-luna", "gpt-5.6-sol", "gpt-5.6-terra"].sort());
    expect(CODEX_MODEL_CATALOG.map((model) => model.id)).toContain("gpt-5.6-sol");
    expect(CODEX_MODEL_CATALOG.some((model) => model.id === "o3-mini")).toBe(false);
    expect(CODEX_MODEL_CATALOG[0]?.optionDescriptors?.some((d) => d.id === "reasoningEffort")).toBe(true);
  });

  it("makes Codex 5.6 Luna the standard with Max reasoning and Fast tier", () => {
    const luna = CODEX_MODEL_CATALOG.find((model) => model.id === "gpt-5.6-luna");
    expect(luna?.isDefault).toBe(true);
    expect(CODEX_MODEL_CATALOG.filter((model) => model.isDefault).map((model) => model.id)).toEqual(["gpt-5.6-luna"]);

    const effort = luna?.optionDescriptors?.find((descriptor) => descriptor.id === "reasoningEffort");
    expect(effort?.type).toBe("select");
    if (effort?.type === "select") {
      expect(effort.currentValue).toBe("max");
      expect(effort.options.find((option) => option.isDefault)?.id).toBe("max");
    }

    const tier = luna?.optionDescriptors?.find((descriptor) => descriptor.id === "serviceTier");
    expect(tier?.type).toBe("select");
    if (tier?.type === "select") {
      expect(tier.currentValue).toBe("flex");
      expect(tier.options.find((option) => option.id === "flex")?.label).toBe("Fast");
    }
  });

  it("forces live Codex Luna onto Max + Fast even when the CLI reports other defaults", () => {
    const patched = applyCodexLunaStandardDefaults(
      applyPreferredCodexDefault([
        {
          id: "gpt-5.6-sol",
          name: "GPT-5.6 Sol",
          provider: "codex",
          contextWindow: 256000,
          supportsThinking: false,
          isReasoningModel: true,
          recommendedFor: ["drafting"],
          isDefault: true,
        },
        {
          id: "gpt-5.6-luna",
          name: "GPT-5.6 Luna",
          provider: "codex",
          contextWindow: 256000,
          supportsThinking: false,
          isReasoningModel: true,
          recommendedFor: ["drafting"],
          optionDescriptors: [
            {
              id: "reasoningEffort",
              label: "Reasoning",
              type: "select",
              currentValue: "low",
              options: [
                { id: "low", label: "Low", isDefault: true },
                { id: "max", label: "Max" },
              ],
            },
            {
              id: "serviceTier",
              label: "Service Tier",
              type: "select",
              currentValue: "default",
              options: [
                { id: "default", label: "Standard", isDefault: true },
                { id: "flex", label: "Fast" },
              ],
            },
          ],
        },
      ]),
    );

    const luna = patched.find((model) => model.id === "gpt-5.6-luna");
    expect(luna?.isDefault).toBe(true);
    expect(patched.find((model) => model.id === "gpt-5.6-sol")?.isDefault).toBeFalsy();
    const effort = luna?.optionDescriptors?.find((descriptor) => descriptor.id === "reasoningEffort");
    const tier = luna?.optionDescriptors?.find((descriptor) => descriptor.id === "serviceTier");
    expect(effort?.type === "select" ? effort.currentValue : undefined).toBe("max");
    expect(tier?.type === "select" ? tier.currentValue : undefined).toBe("flex");
  });
});

describe("parseOpenCodeModelsCli", () => {
  it("parses verbose slug + JSON blocks the way t3code does", () => {
    const stdout = [
      "anthropic/claude-sonnet-4-5",
      JSON.stringify({
        id: "claude-sonnet-4-5",
        providerID: "anthropic",
        name: "Claude Sonnet 4.5",
        capabilities: { reasoning: true },
        limit: { context: 200000 },
        variants: { none: {}, high: {} },
      }),
      "openai/gpt-5.6-sol",
      JSON.stringify({
        id: "gpt-5.6-sol",
        providerID: "openai",
        name: "GPT-5.6 Sol",
        variants: { low: {}, medium: {}, high: {} },
      }),
    ].join("\n");

    const models = parseOpenCodeModelsCli(stdout);
    expect(models).toHaveLength(2);
    expect(models[0]?.id).toBe("anthropic/claude-sonnet-4-5");
    expect(models[0]?.name).toBe("Claude Sonnet 4.5");
    expect(models[0]?.subProvider).toBe("anthropic");
    expect(models[0]?.optionDescriptors?.some((d) => d.id === "variant")).toBe(true);
    expect(models[1]?.id).toBe("openai/gpt-5.6-sol");
  });

  it("does not treat a JSON body with a slash and no spaces as a new slug", () => {
    const stdout = [
      "openrouter/qwen/qwen3-coder",
      JSON.stringify({ id: "qwen/qwen3-coder", providerID: "openrouter", name: "qwen3-coder" }),
    ].join("\n");

    const models = parseOpenCodeModelsCli(stdout);
    expect(models).toHaveLength(1);
    expect(models[0]?.id).toBe("openrouter/qwen/qwen3-coder");
    expect(models[0]?.name).toBe("qwen3-coder");
  });
});

describe("parseOpenCodeAgentListCli", () => {
  it("parses agent headers and marks known hidden agents", () => {
    const stdout = [
      "build (primary)",
      "  " + JSON.stringify([{ permission: "*", action: "allow", pattern: "*" }]),
      "compaction (primary)",
      "  " + JSON.stringify([{ permission: "*", action: "allow", pattern: "*" }]),
    ].join("\n");

    const agents = parseOpenCodeAgentListCli(stdout);
    expect(agents[0]).toMatchObject({ name: "build", mode: "primary", hidden: false });
    expect(agents[1]).toMatchObject({ name: "compaction", hidden: true });
  });
});
