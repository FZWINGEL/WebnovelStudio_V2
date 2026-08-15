import { BaseCliProvider } from "./cli.base.js";
import type { CompletionOptions, DiscoveredModel } from "../types.js";
import { discoverGrokModels } from "./discover.js";

export class GrokCliProvider extends BaseCliProvider {
  name = "grok";
  executableName = "grok";

  buildArgs(options?: CompletionOptions): string[] {
    const args: string[] = ["-p"];

    if (options?.model) {
      args.push("--model", options.model);
    }

    return args;
  }

  override async listModels(): Promise<DiscoveredModel[]> {
    return discoverGrokModels();
  }
}
