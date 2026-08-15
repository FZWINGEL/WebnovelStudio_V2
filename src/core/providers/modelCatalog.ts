import type {
  BooleanProviderOptionDescriptor,
  DiscoveredModel,
  ProviderOptionChoice,
  SelectProviderOptionDescriptor,
} from "./types.js";

export type ModelCatalogEntry = DiscoveredModel;

function choice(id: string, label: string, isDefault = false, description?: string): ProviderOptionChoice {
  return description ? { id, label, isDefault, description } : { id, label, ...(isDefault ? { isDefault } : {}) };
}

function select(
  id: string,
  label: string,
  options: ProviderOptionChoice[],
  extra?: { promptInjectedValues?: string[] },
): SelectProviderOptionDescriptor {
  const currentValue = options.find((option) => option.isDefault)?.id;
  return {
    id,
    label,
    type: "select",
    options,
    ...(currentValue ? { currentValue } : {}),
    ...(extra?.promptInjectedValues ? { promptInjectedValues: extra.promptInjectedValues } : {}),
  };
}

function bool(id: string, label: string): BooleanProviderOptionDescriptor {
  return { id, label, type: "boolean" };
}

const CLAUDE_EFFORT_HIGH_DEFAULT = [
  choice("low", "Low"),
  choice("medium", "Medium"),
  choice("high", "High", true),
  choice("xhigh", "Extra High"),
  choice("max", "Max"),
  choice("ultracode", "Ultracode", false, "xhigh effort plus multi-agent workflow orchestration"),
  choice("ultrathink", "Ultrathink"),
];

const CLAUDE_EFFORT_SONNET = [
  choice("low", "Low"),
  choice("medium", "Medium"),
  choice("high", "High", true),
  choice("xhigh", "Extra High"),
  choice("max", "Max"),
  choice("ultrathink", "Ultrathink"),
];

const CODEX_REASONING = [
  choice("none", "None"),
  choice("minimal", "Minimal"),
  choice("low", "Low", true),
  choice("medium", "Medium"),
  choice("high", "High"),
  choice("xhigh", "Extra High"),
  choice("max", "Max"),
  choice("ultra", "Ultra"),
];

const CODEX_REASONING_LUNA = [
  choice("none", "None"),
  choice("minimal", "Minimal"),
  choice("low", "Low"),
  choice("medium", "Medium"),
  choice("high", "High"),
  choice("xhigh", "Extra High"),
  choice("max", "Max", true),
  choice("ultra", "Ultra"),
];

const CODEX_SERVICE_LUNA = [choice("default", "Standard"), choice("flex", "Fast", true)];

function model(
  provider: string,
  id: string,
  name: string,
  extra: Partial<DiscoveredModel> = {},
): DiscoveredModel {
  const descriptors = extra.optionDescriptors ?? [];
  const hasThinking = descriptors.some((d) => d.id === "thinking");
  const hasReasoning = descriptors.some((d) => d.id === "effort" || d.id === "reasoningEffort");
  return {
    id,
    name,
    provider,
    contextWindow: extra.contextWindow ?? 200000,
    supportsThinking: extra.supportsThinking ?? hasThinking,
    isReasoningModel: extra.isReasoningModel ?? hasReasoning,
    recommendedFor: extra.recommendedFor ?? ["drafting"],
    ...(extra.isLegacy ? { isLegacy: true } : {}),
    ...(extra.isDefault ? { isDefault: true } : {}),
    ...(extra.subProvider ? { subProvider: extra.subProvider } : {}),
    ...(descriptors.length > 0 ? { optionDescriptors: descriptors } : {}),
  };
}

export const CURRENT_CLAUDE_MODELS = new Set(["claude-fable-5", "claude-opus-5", "claude-sonnet-5"]);
export const CURRENT_CODEX_MODELS = new Set(["gpt-5.6-luna", "gpt-5.6-terra", "gpt-5.6-sol"]);
export const PREFERRED_DEFAULT_CODEX_MODELS = ["gpt-5.6-luna", "gpt-5.6-sol", "gpt-5.6-terra"];
export const STANDARD_CODEX_MODEL = "gpt-5.6-luna";

export const MINIMUM_CLAUDE_OPUS_5_VERSION = "2.1.219";
export const MINIMUM_CLAUDE_FABLE_5_VERSION = "2.1.169";
export const MINIMUM_CLAUDE_OPUS_4_8_VERSION = "2.1.154";
export const MINIMUM_CLAUDE_OPUS_4_7_VERSION = "2.1.111";

export const CLAUDE_MODEL_CATALOG: DiscoveredModel[] = [
  model("claude", "claude-fable-5", "Claude Fable 5", {
    contextWindow: 1000000,
    optionDescriptors: [
      select("effort", "Reasoning", CLAUDE_EFFORT_HIGH_DEFAULT, { promptInjectedValues: ["ultrathink"] }),
      select("contextWindow", "Context Window", [choice("200k", "200k"), choice("1m", "1M", true)]),
    ],
  }),
  model("claude", "claude-opus-5", "Claude Opus 5", {
    contextWindow: 1000000,
    optionDescriptors: [
      select("effort", "Reasoning", CLAUDE_EFFORT_HIGH_DEFAULT, { promptInjectedValues: ["ultrathink"] }),
      bool("fastMode", "Fast Mode"),
      select("contextWindow", "Context Window", [choice("200k", "200k"), choice("1m", "1M", true)]),
    ],
  }),
  model("claude", "claude-opus-4-8", "Claude Opus 4.8", {
    optionDescriptors: [
      select("effort", "Reasoning", CLAUDE_EFFORT_HIGH_DEFAULT, { promptInjectedValues: ["ultrathink"] }),
      bool("fastMode", "Fast Mode"),
    ],
  }),
  model("claude", "claude-opus-4-7", "Claude Opus 4.7", {
    optionDescriptors: [
      select("effort", "Reasoning", [
        choice("low", "Low"),
        choice("medium", "Medium"),
        choice("high", "High"),
        choice("xhigh", "Extra High", true),
        choice("max", "Max"),
        choice("ultrathink", "Ultrathink"),
      ], { promptInjectedValues: ["ultrathink"] }),
      bool("fastMode", "Fast Mode"),
    ],
  }),
  model("claude", "claude-opus-4-6", "Claude Opus 4.6", {
    contextWindow: 1000000,
    optionDescriptors: [
      select("effort", "Reasoning", [
        choice("low", "Low"),
        choice("medium", "Medium"),
        choice("high", "High", true),
        choice("max", "Max"),
        choice("ultrathink", "Ultrathink"),
      ], { promptInjectedValues: ["ultrathink"] }),
      bool("fastMode", "Fast Mode"),
      select("contextWindow", "Context Window", [choice("200k", "200k"), choice("1m", "1M", true)]),
    ],
  }),
  model("claude", "claude-opus-4-5", "Claude Opus 4.5", {
    optionDescriptors: [
      select("effort", "Reasoning", [
        choice("low", "Low"),
        choice("medium", "Medium"),
        choice("high", "High", true),
        choice("max", "Max"),
      ]),
      bool("fastMode", "Fast Mode"),
    ],
  }),
  model("claude", "claude-sonnet-5", "Claude Sonnet 5", {
    isDefault: true,
    optionDescriptors: [
      select("effort", "Reasoning", CLAUDE_EFFORT_SONNET, { promptInjectedValues: ["ultrathink"] }),
      select("contextWindow", "Context Window", [choice("200k", "200k", true), choice("1m", "1M")]),
    ],
  }),
  model("claude", "claude-sonnet-4-6", "Claude Sonnet 4.6", {
    optionDescriptors: [
      select("effort", "Reasoning", [
        choice("low", "Low"),
        choice("medium", "Medium"),
        choice("high", "High", true),
        choice("max", "Max"),
        choice("ultrathink", "Ultrathink"),
      ], { promptInjectedValues: ["ultrathink"] }),
      select("contextWindow", "Context Window", [choice("200k", "200k", true), choice("1m", "1M")]),
    ],
  }),
  model("claude", "claude-haiku-4-5", "Claude Haiku 4.5", {
    optionDescriptors: [bool("thinking", "Thinking")],
    recommendedFor: ["fast"],
  }),
].map((entry) => (CURRENT_CLAUDE_MODELS.has(entry.id) ? entry : { ...entry, isLegacy: true }));

export const CODEX_MODEL_CATALOG: DiscoveredModel[] = [
  model("codex", "gpt-5.6-luna", "GPT-5.6 Luna", {
    contextWindow: 256000,
    isDefault: true,
    optionDescriptors: [
      select("reasoningEffort", "Reasoning", CODEX_REASONING_LUNA),
      select("serviceTier", "Service Tier", CODEX_SERVICE_LUNA),
    ],
    recommendedFor: ["fast", "drafting"],
  }),
  model("codex", "gpt-5.6-sol", "GPT-5.6 Sol", {
    contextWindow: 256000,
    optionDescriptors: [select("reasoningEffort", "Reasoning", CODEX_REASONING)],
  }),
  model("codex", "gpt-5.6-terra", "GPT-5.6 Terra", {
    contextWindow: 256000,
    optionDescriptors: [select("reasoningEffort", "Reasoning", CODEX_REASONING)],
  }),
  model("codex", "gpt-5.4", "GPT-5.4", {
    contextWindow: 256000,
    isLegacy: true,
    optionDescriptors: [select("reasoningEffort", "Reasoning", CODEX_REASONING)],
  }),
  model("codex", "gpt-5.3-codex", "GPT-5.3 Codex", {
    contextWindow: 256000,
    isLegacy: true,
    optionDescriptors: [select("reasoningEffort", "Reasoning", CODEX_REASONING)],
  }),
];

export const CURSOR_MODEL_CATALOG: DiscoveredModel[] = [
  model("cursor", "auto", "Auto", { isDefault: true, optionDescriptors: [bool("thinking", "Thinking")] }),
];

export const GROK_MODEL_CATALOG: DiscoveredModel[] = [
  model("grok", "grok-build", "Grok Build", { isDefault: true, contextWindow: 128000 }),
];

export const OPENCODE_MODEL_CATALOG: DiscoveredModel[] = [
  model("opencode", "openai/gpt-5.6-sol", "GPT-5.6 Sol", { subProvider: "OpenAI", contextWindow: 256000 }),
];

export const MOCK_MODEL_CATALOG: DiscoveredModel[] = [
  model("mock", "mock-gpt4", "Mock Fast Engine", { contextWindow: 128000 }),
];

export const RECOMMENDED_MODELS: Record<string, DiscoveredModel[]> = {
  claude: CLAUDE_MODEL_CATALOG,
  codex: CODEX_MODEL_CATALOG,
  cursor: CURSOR_MODEL_CATALOG,
  grok: GROK_MODEL_CATALOG,
  opencode: OPENCODE_MODEL_CATALOG,
  mock: MOCK_MODEL_CATALOG,
};

export function compareSemver(left: string, right: string): number {
  const parse = (value: string) =>
    value
      .replace(/^v/i, "")
      .split(/[.-]/)
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  }
  return 0;
}

export function parseCliVersion(stdout: string): string | null {
  const match = stdout.match(/\b(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.]+)?)\b/);
  return match?.[1] ?? null;
}

export function claudeCatalogForVersion(version: string | null): DiscoveredModel[] {
  return CLAUDE_MODEL_CATALOG.filter((entry) => {
    if (entry.id === "claude-opus-5") return Boolean(version && compareSemver(version, MINIMUM_CLAUDE_OPUS_5_VERSION) >= 0);
    if (entry.id === "claude-fable-5") return Boolean(version && compareSemver(version, MINIMUM_CLAUDE_FABLE_5_VERSION) >= 0);
    if (entry.id === "claude-opus-4-8") return Boolean(version && compareSemver(version, MINIMUM_CLAUDE_OPUS_4_8_VERSION) >= 0);
    if (entry.id === "claude-opus-4-7") return Boolean(version && compareSemver(version, MINIMUM_CLAUDE_OPUS_4_7_VERSION) >= 0);
    return true;
  });
}

export function mergeDiscoveredModels(
  live: DiscoveredModel[],
  fallback: DiscoveredModel[],
): DiscoveredModel[] {
  if (live.length === 0) return fallback;
  const seen = new Set(live.map((model) => model.id));
  return [...live, ...fallback.filter((model) => !seen.has(model.id)).map((model) => ({ ...model, isLegacy: true }))];
}

export function applyPreferredCodexDefault(models: DiscoveredModel[]): DiscoveredModel[] {
  const preferred = PREFERRED_DEFAULT_CODEX_MODELS.find((slug) => models.some((model) => model.id === slug));
  if (!preferred) return models;
  return models.map((model) =>
    model.id === preferred ? { ...model, isDefault: true } : model.isDefault ? { ...model, isDefault: undefined } : model,
  );
}

function patchSelectDefault(
  descriptor: SelectProviderOptionDescriptor,
  match: (option: ProviderOptionChoice) => boolean,
): SelectProviderOptionDescriptor {
  const selected = descriptor.options.find(match);
  if (!selected) return descriptor;
  return {
    ...descriptor,
    currentValue: selected.id,
    options: descriptor.options.map((option) => ({ ...option, isDefault: option.id === selected.id })),
  };
}

/** Luna's studio default: Max reasoning and the Fast service tier. */
export function applyCodexLunaStandardDefaults(models: DiscoveredModel[]): DiscoveredModel[] {
  const catalogDescriptors =
    CODEX_MODEL_CATALOG.find((entry) => entry.id === STANDARD_CODEX_MODEL)?.optionDescriptors ?? [];

  return models.map((model) => {
    if (model.id !== STANDARD_CODEX_MODEL) return model;
    const merged = [...(model.optionDescriptors ?? [])];
    for (const descriptor of catalogDescriptors) {
      if (!merged.some((item) => item.id === descriptor.id)) merged.push(descriptor);
    }
    const optionDescriptors = merged.map((descriptor) => {
      if (descriptor.type !== "select") return descriptor;
      if (descriptor.id === "reasoningEffort") {
        const preferred =
          descriptor.options.find((option) => option.id === "max") ??
          descriptor.options.find((option) => option.id === "xhigh") ??
          descriptor.options.find((option) => option.id === "high");
        return preferred ? patchSelectDefault(descriptor, (option) => option.id === preferred.id) : descriptor;
      }
      if (descriptor.id === "serviceTier") {
        const preferred =
          descriptor.options.find((option) => option.label === "Fast" || option.id === "fast" || option.id === "flex");
        return preferred ? patchSelectDefault(descriptor, (option) => option.id === preferred.id) : descriptor;
      }
      return descriptor;
    });
    return { ...model, isDefault: true, optionDescriptors };
  });
}

export function descriptorsFromReasoningEfforts(
  efforts: string[],
  defaultEffort?: string,
): SelectProviderOptionDescriptor[] {
  if (efforts.length === 0) return [];
  const options = efforts.map((effort) =>
    choice(effort, CODEX_REASONING.find((item) => item.id === effort)?.label ?? effort, effort === defaultEffort),
  );
  if (!options.some((option) => option.isDefault) && options[0]) options[0].isDefault = true;
  return [select("reasoningEffort", "Reasoning", options)];
}
