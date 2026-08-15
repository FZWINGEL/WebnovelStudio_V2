import { BaseCliProvider } from "./cli.base.js";
import type { CompletionOptions, DiscoveredModel } from "../types.js";
import { getOptionString } from "../optionSelections.js";
import { discoverOpenCodeModels } from "./discover.js";

export class OpenCodeCliProvider extends BaseCliProvider {
  name = "opencode";
  executableName = "opencode";

  buildArgs(options?: CompletionOptions): string[] {
    const args: string[] = ["prompt"];

    if (options?.model) {
      args.push("--model", options.model);
    }

    const agent = getOptionString(options?.optionSelections, "agent");
    if (agent) {
      args.push("--agent", agent);
    }

    const variant = getOptionString(options?.optionSelections, "variant");
    if (variant) {
      args.push("--variant", variant);
    }

    return args;
  }

  override async listModels(): Promise<DiscoveredModel[]> {
    return discoverOpenCodeModels();
  }
}
