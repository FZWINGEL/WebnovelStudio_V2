import { BaseCliProvider } from "./cli.base.js";
import type { CompletionOptions, DiscoveredModel } from "../types.js";
import { getOptionBoolean, getOptionString } from "../optionSelections.js";
import { discoverClaudeModels } from "./discover.js";

function normalizeClaudeCliEffort(effort: string | undefined, model: string | undefined): string | undefined {
  if (!effort || effort === "ultrathink") return undefined;
  if (effort === "ultracode") return "xhigh";
  if (
    effort === "xhigh" &&
    model !== "claude-fable-5" &&
    model !== "claude-opus-5" &&
    model !== "claude-opus-4-8" &&
    model !== "claude-sonnet-5"
  ) {
    return "max";
  }
  if (effort === "max" && model === "claude-sonnet-4-6") return "high";
  return effort;
}

export class ClaudeCliProvider extends BaseCliProvider {
  name = "claude";
  executableName = "claude";

  buildArgs(options?: CompletionOptions): string[] {
    const args: string[] = ["-p", "--dangerously-skip-permissions"];
    const model = options?.model;
    const contextWindow = getOptionString(options?.optionSelections, "contextWindow");
    if (model) {
      args.push("--model", contextWindow === "1m" ? `${model}[1m]` : model);
    }

    const effort = getOptionString(options?.optionSelections, "effort") ?? options?.reasoningEffort;
    const cliEffort = normalizeClaudeCliEffort(effort, model);
    if (cliEffort) {
      args.push("--effort", cliEffort);
    }

    const settings: Record<string, boolean> = {};
    if (getOptionBoolean(options?.optionSelections, "thinking") === true) {
      settings.alwaysThinkingEnabled = true;
    }
    if (getOptionBoolean(options?.optionSelections, "fastMode") === true) {
      settings.fastMode = true;
    }
    if (effort === "ultracode") {
      settings.ultracode = true;
    }
    if (Object.keys(settings).length > 0) {
      args.push("--settings", JSON.stringify(settings));
    }

    return args;
  }

  override async listModels(): Promise<DiscoveredModel[]> {
    return discoverClaudeModels();
  }
}
