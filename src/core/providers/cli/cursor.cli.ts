import { BaseCliProvider } from "./cli.base.js";
import type { CompletionOptions, DiscoveredModel } from "../types.js";
import { discoverCursorModels } from "./discover.js";

export class CursorCliProvider extends BaseCliProvider {
  name = "cursor";
  executableName = "cursor-agent";

  buildArgs(options?: CompletionOptions): string[] {
    const args: string[] = ["-p"];

    if (options?.model) {
      args.push("--model", options.model);
    }

    return args;
  }

  override async isAvailable(): Promise<boolean> {
    this.executableName = "cursor-agent";
    if (await super.isAvailable()) return true;
    this.executableName = "agent";
    return super.isAvailable();
  }

  override async listModels(): Promise<DiscoveredModel[]> {
    return discoverCursorModels();
  }
}
