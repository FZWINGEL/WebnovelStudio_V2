import { config, RECOMMENDED_MODELS, type ModelCatalogEntry } from "../../config/index.js";
import type { ModelProvider, ProviderCapabilities, DiscoveredModel } from "./types.js";
import { MockProvider } from "./mock.provider.js";
import {
  ClaudeCliProvider,
  CodexCliProvider,
  OpenCodeCliProvider,
  CursorCliProvider,
  GrokCliProvider,
} from "./cli/index.js";

export interface RegisteredProviderInstance {
  readonly id: string;
  readonly driverKind: "cli" | "mock";
  readonly displayName: string;
  readonly isConfigured: boolean;
  readonly defaultModel: string;
  readonly capabilities: ProviderCapabilities;
  readonly adapter: ModelProvider;
  readonly catalog: ModelCatalogEntry[];
}

export class ProviderAdapterRegistry {
  private instances = new Map<string, RegisteredProviderInstance>();
  private defaultInstanceId: string;

  constructor() {
    this.defaultInstanceId = config.defaultProvider || "claude";
    this.registerDefaults();
  }

  private registerDefaults(): void {
    // 1. Claude Code CLI (Claude)
    this.register({
      id: "claude",
      driverKind: "cli",
      displayName: "Claude Code CLI",
      isConfigured: true,
      defaultModel: "claude-sonnet-5",
      capabilities: {
        streaming: true,
        structuredOutput: true,
        extendedThinking: true,
        reasoningModels: true,
      },
      adapter: new ClaudeCliProvider(),
      catalog: RECOMMENDED_MODELS.claude || [],
    });

    // 2. Codex CLI (Codex)
    this.register({
      id: "codex",
      driverKind: "cli",
      displayName: "Codex CLI",
      isConfigured: true,
      defaultModel: "gpt-5.6-luna",
      capabilities: {
        streaming: true,
        structuredOutput: true,
        extendedThinking: true,
        reasoningModels: true,
      },
      adapter: new CodexCliProvider(),
      catalog: RECOMMENDED_MODELS.codex || [],
    });

    // 3. Cursor CLI (Cursor)
    this.register({
      id: "cursor",
      driverKind: "cli",
      displayName: "Cursor Agent CLI",
      isConfigured: true,
      defaultModel: "auto",
      capabilities: {
        streaming: true,
        structuredOutput: true,
        extendedThinking: true,
        reasoningModels: true,
      },
      adapter: new CursorCliProvider(),
      catalog: RECOMMENDED_MODELS.cursor || [],
    });

    // 4. Grok Build CLI (Grok)
    this.register({
      id: "grok",
      driverKind: "cli",
      displayName: "Grok Build CLI",
      isConfigured: true,
      defaultModel: "grok-build",
      capabilities: {
        streaming: true,
        structuredOutput: true,
        extendedThinking: false,
        reasoningModels: false,
      },
      adapter: new GrokCliProvider(),
      catalog: RECOMMENDED_MODELS.grok || [],
    });

    // 5. OpenCode CLI (OpenCode)
    this.register({
      id: "opencode",
      driverKind: "cli",
      displayName: "OpenCode CLI",
      isConfigured: true,
      defaultModel: "openai/gpt-5",
      capabilities: {
        streaming: true,
        structuredOutput: true,
        extendedThinking: true,
        reasoningModels: true,
      },
      adapter: new OpenCodeCliProvider(),
      catalog: RECOMMENDED_MODELS.opencode || [],
    });

    // 6. Mock (Deterministic testing & offline)
    this.register({
      id: "mock",
      driverKind: "mock",
      displayName: "Mock Engine (Test & Offline)",
      isConfigured: true,
      defaultModel: "mock-gpt4",
      capabilities: {
        streaming: true,
        structuredOutput: true,
        extendedThinking: false,
        reasoningModels: false,
      },
      adapter: new MockProvider(),
      catalog: RECOMMENDED_MODELS.mock || [],
    });
  }

  register(instance: RegisteredProviderInstance): void {
    this.instances.set(instance.id.toLowerCase(), instance);
  }

  get(idOrDriver?: string): ModelProvider {
    const key = (idOrDriver || this.defaultInstanceId).toLowerCase();

    // Exact instance match
    const instance = this.instances.get(key);
    if (instance) return instance.adapter;

    // Alias matches
    if (key === "claude-cli" || key === "anthropic") return this.instances.get("claude")?.adapter || new MockProvider();
    if (key === "codex-cli" || key === "openai") return this.instances.get("codex")?.adapter || new MockProvider();
    if (key === "cursor-cli") return this.instances.get("cursor")?.adapter || new MockProvider();
    if (key === "grok-cli") return this.instances.get("grok")?.adapter || new MockProvider();
    if (key === "opencode-cli") return this.instances.get("opencode")?.adapter || new MockProvider();

    // Fallback to default instance or mock
    const defaultInst = this.instances.get(this.defaultInstanceId.toLowerCase());
    return defaultInst?.adapter || new MockProvider();
  }

  getInstance(idOrDriver: string): RegisteredProviderInstance | undefined {
    return this.instances.get(idOrDriver.toLowerCase());
  }

  listInstances(): RegisteredProviderInstance[] {
    return Array.from(this.instances.values());
  }

  setDefault(instanceId: string): void {
    if (this.instances.has(instanceId.toLowerCase())) {
      this.defaultInstanceId = instanceId.toLowerCase();
    }
  }

  getDefaultId(): string {
    return this.defaultInstanceId;
  }

  async discoverModels(providerId?: string): Promise<Record<string, DiscoveredModel[]>> {
    const results: Record<string, DiscoveredModel[]> = {};

    if (providerId) {
      const instance = this.instances.get(providerId.toLowerCase());
      if (instance) {
        if (instance.adapter.listModels) {
          const live = await instance.adapter.listModels();
          results[instance.id] = live.length > 0 ? live : instance.catalog;
        } else {
          results[instance.id] = instance.catalog;
        }
      }
      return results;
    }

    // Return catalog / live models across all CLI providers
    await Promise.all(
      Array.from(this.instances.values()).map(async (inst) => {
        try {
          if (inst.adapter.listModels) {
            const live = await inst.adapter.listModels();
            results[inst.id] = live.length > 0 ? live : inst.catalog;
          } else {
            results[inst.id] = inst.catalog;
          }
        } catch {
          results[inst.id] = inst.catalog;
        }
      })
    );

    return results;
  }
}

// Global registry singleton
export const providerRegistry = new ProviderAdapterRegistry();
