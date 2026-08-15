import { BaseCliProvider } from "./cli.base.js";
import type { CompletionOptions, DiscoveredModel } from "../types.js";
import { getOptionString } from "../optionSelections.js";
import { discoverCodexModels } from "./discover.js";

export class CodexCliProvider extends BaseCliProvider {
  name = "codex";
  executableName = "codex";

  buildArgs(options?: CompletionOptions): string[] {
    const args: string[] = ["exec", "--ephemeral", "--skip-git-repo-check", "-s", "read-only"];

    if (options?.model) {
      args.push("-m", options.model);
    }

    const effort = getOptionString(options?.optionSelections, "reasoningEffort") ?? options?.reasoningEffort;
    if (effort) {
      args.push("--config", `model_reasoning_effort="${effort}"`);
    }

    const serviceTier = getOptionString(options?.optionSelections, "serviceTier");
    if (serviceTier && serviceTier !== "default") {
      args.push("--config", `service_tier="${serviceTier}"`);
    }

    args.push("-");
    return args;
  }

  override async listModels(): Promise<DiscoveredModel[]> {
    return discoverCodexModels();
  }
}
