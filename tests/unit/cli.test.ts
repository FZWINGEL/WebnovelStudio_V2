import { describe, it, expect } from "vitest";
import {
  ClaudeCliProvider,
  CodexCliProvider,
  OpenCodeCliProvider,
  CursorCliProvider,
  GrokCliProvider,
  ProviderAdapterRegistry,
} from "../../src/core/providers/index.js";

describe("CLI Subprocess Providers (t3code style)", () => {
  it("should format arguments correctly for Claude Code CLI", () => {
    const provider = new ClaudeCliProvider();
    const args = provider.buildArgs({
      model: "claude-sonnet-5",
      reasoningEffort: "high",
    });

    expect(args).toContain("-p");
    expect(args).toContain("--dangerously-skip-permissions");
    expect(args).toContain("--model");
    expect(args).toContain("claude-sonnet-5");
    expect(args).toContain("--effort");
    expect(args).toContain("high");
  });

  it("should format arguments correctly for Codex CLI", () => {
    const provider = new CodexCliProvider();
    const args = provider.buildArgs({
      model: "gpt-5.6-sol",
      reasoningEffort: "medium",
    });

    expect(args[0]).toBe("exec");
    expect(args).toContain("--ephemeral");
    expect(args).toContain("--skip-git-repo-check");
    expect(args).toContain("-s");
    expect(args).toContain("read-only");
    expect(args).toContain("-m");
    expect(args).toContain("gpt-5.6-sol");
    expect(args).toContain("--config");
    expect(args).toContain('model_reasoning_effort="medium"');
    expect(args[args.length - 1]).toBe("-");
  });

  it("maps t3code option selections onto Claude and Codex CLI flags", () => {
    const claude = new ClaudeCliProvider();
    const claudeArgs = claude.buildArgs({
      model: "claude-opus-5",
      optionSelections: [
        { id: "effort", value: "high" },
        { id: "fastMode", value: true },
        { id: "contextWindow", value: "1m" },
      ],
    });
    expect(claudeArgs).toContain("claude-opus-5[1m]");
    expect(claudeArgs).toContain("--effort");
    expect(claudeArgs).toContain("high");
    expect(claudeArgs).toContain("--settings");
    expect(claudeArgs).toContain(JSON.stringify({ fastMode: true }));

    const codex = new CodexCliProvider();
    const codexArgs = codex.buildArgs({
      model: "gpt-5.6-sol",
      optionSelections: [
        { id: "reasoningEffort", value: "xhigh" },
        { id: "serviceTier", value: "priority" },
      ],
    });
    expect(codexArgs).toContain('model_reasoning_effort="xhigh"');
    expect(codexArgs).toContain('service_tier="priority"');

    const lunaArgs = codex.buildArgs({
      model: "gpt-5.6-luna",
      optionSelections: [
        { id: "reasoningEffort", value: "max" },
        { id: "serviceTier", value: "flex" },
      ],
    });
    expect(lunaArgs).toContain("-m");
    expect(lunaArgs).toContain("gpt-5.6-luna");
    expect(lunaArgs).toContain('model_reasoning_effort="max"');
    expect(lunaArgs).toContain('service_tier="flex"');
  });

  it("should format arguments correctly for OpenCode CLI", () => {
    const provider = new OpenCodeCliProvider();
    const args = provider.buildArgs({ model: "custom-model" });

    expect(args[0]).toBe("prompt");
    expect(args).toContain("--model");
    expect(args).toContain("custom-model");
  });

  it("should format arguments correctly for Cursor and Grok CLIs", () => {
    const cursor = new CursorCliProvider();
    const grok = new GrokCliProvider();

    expect(cursor.buildArgs()[0]).toBe("-p");
    expect(grok.buildArgs()[0]).toBe("-p");
  });

  it("should resolve CLI adapters through ProviderAdapterRegistry", () => {
    const registry = new ProviderAdapterRegistry();

    expect(registry.get("claude").name).toBe("claude");
    expect(registry.get("codex").name).toBe("codex");
    expect(registry.get("opencode").name).toBe("opencode");
    expect(registry.get("cursor").name).toBe("cursor");
    expect(registry.get("grok").name).toBe("grok");

    // Test alias lookup
    expect(registry.get("claude-cli").name).toBe("claude");
    expect(registry.get("codex-cli").name).toBe("codex");
    expect(registry.get("cursor-cli").name).toBe("cursor");
    expect(registry.get("opencode-cli").name).toBe("opencode");
    expect(registry.get("grok-cli").name).toBe("grok");
  });
});
