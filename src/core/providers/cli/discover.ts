import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { DiscoveredModel, ProviderOptionDescriptor } from "../types.js";
import {
  applyCodexLunaStandardDefaults,
  applyPreferredCodexDefault,
  claudeCatalogForVersion,
  CLAUDE_MODEL_CATALOG,
  CODEX_MODEL_CATALOG,
  CURRENT_CODEX_MODELS,
  CURSOR_MODEL_CATALOG,
  descriptorsFromReasoningEfforts,
  GROK_MODEL_CATALOG,
  mergeDiscoveredModels,
  OPENCODE_MODEL_CATALOG,
  parseCliVersion,
} from "../modelCatalog.js";

const DEFAULT_TIMEOUT_MS = 8_000;
const OPENCODE_SLUG_LINE = /^(\S+\/\S+)\s*$/;
const OPENCODE_AGENT_HEADER = /^(.+)\s+\((\S+)\)\s*$/;
const KNOWN_HIDDEN_AGENTS = new Set(["compaction", "summary", "title"]);
const CURSOR_BINARIES = ["cursor-agent", "agent"];

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export function runCli(
  command: string,
  args: string[],
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const proc = spawn(command, args, {
      shell: process.platform === "win32",
      env: { ...process.env, PAGER: "cat", CI: "1" },
    });
    const timer = setTimeout(() => {
      killProcessTree(proc);
      if (!settled) {
        settled = true;
        reject(new Error(`${command} timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);
    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ code, stdout, stderr });
      }
    });
  });
}

function killProcessTree(proc: ChildProcessWithoutNullStreams): void {
  try {
    proc.kill();
  } catch {
    // already exited
  }
}

class JsonlSession {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
  private closed = false;
  private readonly timer: ReturnType<typeof setTimeout>;

  constructor(
    command: string,
    args: string[],
    private readonly jsonrpc: boolean,
    timeoutMs: number,
  ) {
    this.proc = spawn(command, args, {
      shell: process.platform === "win32",
      env: { ...process.env, PAGER: "cat", CI: "1" },
    });
    this.timer = setTimeout(() => this.fail(new Error(`${command} RPC timed out`)), timeoutMs);
    this.proc.stdout.on("data", (chunk: Buffer) => this.consume(chunk.toString("utf8")));
    this.proc.on("error", (err) => this.fail(err));
    this.proc.on("close", () => {
      if (this.pending.size > 0) {
        this.fail(new Error(`${command} closed before RPC completed`));
        return;
      }
      this.closed = true;
      clearTimeout(this.timer);
    });
  }

  private consume(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const parsed = JSON.parse(trimmed) as { id?: number; result?: unknown; error?: { message?: string } };
        if (typeof parsed.id !== "number") continue;
        const waiter = this.pending.get(parsed.id);
        if (!waiter) continue;
        this.pending.delete(parsed.id);
        if (parsed.error) {
          waiter.reject(new Error(parsed.error.message ?? "RPC error"));
        } else {
          waiter.resolve(parsed.result);
        }
      } catch {
        // ignore non-JSON chatter
      }
    }
  }

  private send(payload: unknown): void {
    this.proc.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method: string, params?: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("RPC session closed"));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send(
        this.jsonrpc
          ? { jsonrpc: "2.0", id, method, params: params ?? {} }
          : { id, method, ...(params === undefined ? {} : { params }) },
      );
    });
  }

  notify(method: string, params?: unknown): void {
    this.send(
      this.jsonrpc
        ? { jsonrpc: "2.0", method, params: params ?? {} }
        : params === undefined
          ? { method }
          : { method, params },
    );
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    for (const waiter of this.pending.values()) {
      waiter.reject(new Error("RPC session closed"));
    }
    this.pending.clear();
    killProcessTree(this.proc);
  }

  private fail(err: Error): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    for (const waiter of this.pending.values()) {
      waiter.reject(err);
    }
    this.pending.clear();
    killProcessTree(this.proc);
  }
}

export async function discoverClaudeModels(): Promise<DiscoveredModel[]> {
  try {
    const result = await runCli("claude", ["--version"], 4_000);
    const version = parseCliVersion(`${result.stdout}\n${result.stderr}`);
    return claudeCatalogForVersion(version);
  } catch {
    return claudeCatalogForVersion(null);
  }
}

function mapCodexLiveModel(raw: Record<string, unknown>): DiscoveredModel | null {
  const id = typeof raw.model === "string" ? raw.model : typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const displayName = typeof raw.displayName === "string" ? raw.displayName : id;
  const name = displayName.replace(/^gpt/i, "GPT").replace(/-([a-z])/g, (_, c: string) => `-${c.toUpperCase()}`);
  const efforts = Array.isArray(raw.supportedReasoningEfforts)
    ? raw.supportedReasoningEfforts
        .map((item) =>
          item && typeof item === "object" && "reasoningEffort" in item
            ? String((item as { reasoningEffort: unknown }).reasoningEffort)
            : typeof item === "string"
              ? item
              : "",
        )
        .filter(Boolean)
    : [];
  const defaultEffort = typeof raw.defaultReasoningEffort === "string" ? raw.defaultReasoningEffort : undefined;
  const descriptors: ProviderOptionDescriptor[] = [
    ...descriptorsFromReasoningEfforts(efforts, defaultEffort),
  ];

  const serviceTiers = Array.isArray(raw.serviceTiers)
    ? raw.serviceTiers
        .map((tier) => {
          if (!tier || typeof tier !== "object") return null;
          const record = tier as { id?: unknown; name?: unknown; description?: unknown };
          if (typeof record.id !== "string") return null;
          return {
            id: record.id,
            label: typeof record.name === "string" ? record.name : record.id,
            ...(typeof record.description === "string" && record.description
              ? { description: record.description }
              : {}),
          };
        })
        .filter((tier): tier is { id: string; label: string; description?: string } => tier !== null)
    : [];
  if (serviceTiers.length > 0) {
    const defaultTier =
      typeof raw.defaultServiceTier === "string" && serviceTiers.some((tier) => tier.id === raw.defaultServiceTier)
        ? raw.defaultServiceTier
        : "default";
    descriptors.push({
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      currentValue: defaultTier,
      options: [
        { id: "default", label: "Standard", isDefault: defaultTier === "default" },
        ...serviceTiers.map((tier) => ({
          ...tier,
          isDefault: tier.id === defaultTier,
        })),
      ],
    });
  }

  return {
    id,
    name,
    provider: "codex",
    contextWindow: 256000,
    supportsThinking: false,
    isReasoningModel: descriptors.some((d) => d.id === "reasoningEffort"),
    recommendedFor: ["drafting"],
    isLegacy: !CURRENT_CODEX_MODELS.has(id),
    isDefault: raw.isDefault === true,
    ...(descriptors.length > 0 ? { optionDescriptors: descriptors } : {}),
  };
}

export async function discoverCodexModels(): Promise<DiscoveredModel[]> {
  const session = new JsonlSession("codex", ["app-server"], false, 8_000);
  try {
    await session.request("initialize", {
      clientInfo: { name: "webnovelstudio", title: "WebnovelStudio", version: "2.0.0" },
      capabilities: { experimentalApi: true },
    });
    session.notify("initialized");
    const live: DiscoveredModel[] = [];
    let cursor: string | undefined;
    do {
      const list = (await session.request("model/list", cursor ? { cursor } : {})) as {
        data?: Array<Record<string, unknown>>;
        nextCursor?: string | null;
      };
      live.push(
        ...(list?.data ?? []).map(mapCodexLiveModel).filter((model): model is DiscoveredModel => model !== null),
      );
      cursor = list?.nextCursor ?? undefined;
    } while (cursor);
    session.close();
    if (live.length > 0) return applyCodexLunaStandardDefaults(applyPreferredCodexDefault(live));
  } catch {
    session.close();
  }
  return CODEX_MODEL_CATALOG;
}

interface OpenCodeParsedModel {
  id?: string;
  name?: string;
  providerID?: string;
  variants?: Record<string, unknown>;
  capabilities?: { reasoning?: boolean };
  limit?: { context?: number };
}

export interface OpenCodeAgent {
  name: string;
  mode: string;
  hidden: boolean;
}

function titleCaseSlug(value: string): string {
  return value
    .split(/[\s_-]+/g)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(" ");
}

function inferDefaultVariant(providerId: string, variants: string[]): string | undefined {
  if (variants.length === 1) return variants[0];
  if (providerId === "anthropic" || providerId.startsWith("google")) {
    return variants.includes("high") ? "high" : undefined;
  }
  if (providerId === "openai" || providerId === "opencode") {
    return variants.includes("medium") ? "medium" : variants.includes("high") ? "high" : undefined;
  }
  return undefined;
}

export function parseOpenCodeModelsCli(stdout: string): DiscoveredModel[] {
  const models: DiscoveredModel[] = [];
  const lines = stdout.split(/\r?\n/);
  let currentSlug: string | null = null;
  const jsonLines: string[] = [];

  const flush = () => {
    if (!currentSlug || jsonLines.length === 0) {
      currentSlug = null;
      jsonLines.length = 0;
      return;
    }
    try {
      const parsed = JSON.parse(jsonLines.join("\n").trim()) as OpenCodeParsedModel;
      const separator = currentSlug.indexOf("/");
      if (separator > 0) {
        const providerId = currentSlug.slice(0, separator);
        const modelId = currentSlug.slice(separator + 1);
        const name = parsed.name?.trim();
        if (name) {
          const variants = Object.keys(parsed.variants ?? {});
          const defaultVariant = inferDefaultVariant(providerId, variants);
          const optionDescriptors: ProviderOptionDescriptor[] =
            variants.length > 0
              ? [
                  {
                    id: "variant",
                    label: "Variant",
                    type: "select",
                    ...(defaultVariant ? { currentValue: defaultVariant } : {}),
                    options: variants.map((value) => ({
                      id: value,
                      label: titleCaseSlug(value),
                      ...(defaultVariant === value ? { isDefault: true } : {}),
                    })),
                  },
                ]
              : [];
          models.push({
            id: currentSlug,
            name,
            provider: "opencode",
            subProvider: providerId,
            contextWindow: parsed.limit?.context ?? 200000,
            supportsThinking: false,
            isReasoningModel: Boolean(parsed.capabilities?.reasoning || variants.length > 0),
            recommendedFor: ["drafting"],
            ...(optionDescriptors.length > 0 ? { optionDescriptors } : {}),
          });
        } else if (modelId) {
          models.push({
            id: currentSlug,
            name: modelId,
            provider: "opencode",
            subProvider: providerId,
            contextWindow: 200000,
            supportsThinking: false,
            isReasoningModel: false,
            recommendedFor: ["drafting"],
          });
        }
      }
    } catch {
      // skip unparseable blocks
    }
    currentSlug = null;
    jsonLines.length = 0;
  };

  for (const line of lines) {
    const slugMatch = line.trimStart().startsWith("{") ? null : OPENCODE_SLUG_LINE.exec(line);
    if (slugMatch) {
      flush();
      currentSlug = slugMatch[1]!;
    } else if (currentSlug) {
      jsonLines.push(line);
    }
  }
  flush();
  return models;
}

export function parseOpenCodeAgentListCli(stdout: string): OpenCodeAgent[] {
  const agents: OpenCodeAgent[] = [];
  const lines = stdout.split(/\r?\n/);
  let currentHeader: { name: string; mode: string } | null = null;
  const blockLines: string[] = [];

  const flush = () => {
    if (!currentHeader) {
      blockLines.length = 0;
      return;
    }
    const jsonStr = blockLines.join("\n").trim();
    if (jsonStr.length > 0) {
      try {
        JSON.parse(jsonStr);
        agents.push({
          name: currentHeader.name,
          mode: currentHeader.mode,
          hidden: KNOWN_HIDDEN_AGENTS.has(currentHeader.name),
        });
      } catch {
        // skip unparseable permission blocks
      }
    }
    currentHeader = null;
    blockLines.length = 0;
  };

  for (const line of lines) {
    const header = OPENCODE_AGENT_HEADER.exec(line.trim());
    if (header) {
      flush();
      currentHeader = { name: header[1]!.trim(), mode: header[2]!.trim() };
    } else if (currentHeader) {
      blockLines.push(line);
    }
  }
  flush();
  return agents;
}

function withOpenCodeAgents(models: DiscoveredModel[], agents: OpenCodeAgent[]): DiscoveredModel[] {
  const primary = agents.filter((agent) => !agent.hidden && (agent.mode === "primary" || agent.mode === "all"));
  if (primary.length === 0) return models;
  const defaultAgent = primary.find((agent) => agent.name === "build")?.name ?? primary[0]?.name;
  const agentDescriptor: ProviderOptionDescriptor = {
    id: "agent",
    label: "Agent",
    type: "select",
    ...(defaultAgent ? { currentValue: defaultAgent } : {}),
    options: primary.map((agent) => ({
      id: agent.name,
      label: titleCaseSlug(agent.name),
      ...(defaultAgent === agent.name ? { isDefault: true } : {}),
    })),
  };
  return models.map((model) => ({
    ...model,
    optionDescriptors: [...(model.optionDescriptors ?? []), agentDescriptor],
  }));
}

export async function discoverOpenCodeModels(): Promise<DiscoveredModel[]> {
  try {
    const result = await runCli("opencode", ["models", "--verbose"], 8_000);
    if (result.code === 0) {
      const live = parseOpenCodeModelsCli(result.stdout);
      if (live.length > 0) {
        try {
          const agentsResult = await runCli("opencode", ["agent", "list"], 6_000);
          if (agentsResult.code === 0) {
            return withOpenCodeAgents(live, parseOpenCodeAgentListCli(agentsResult.stdout));
          }
        } catch {
          // Agent list is optional; models still render without it.
        }
        return live;
      }
    }
  } catch {
    // Fall back to the compact catalog so the picker still has rows.
  }
  return OPENCODE_MODEL_CATALOG;
}

function token(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function flattenCursorSelectOptions(option: Record<string, unknown>): Array<{ value: string; name: string }> {
  if (option.type !== "select" || !Array.isArray(option.options)) return [];
  const out: Array<{ value: string; name: string }> = [];
  for (const entry of option.options) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as { value?: unknown; name?: unknown; options?: unknown };
    if (typeof record.value === "string") {
      out.push({ value: record.value.trim(), name: String(record.name ?? record.value).trim() });
      continue;
    }
    if (Array.isArray(record.options)) {
      for (const nested of record.options) {
        if (!nested || typeof nested !== "object") continue;
        const nestedRecord = nested as { value?: unknown; name?: unknown };
        if (typeof nestedRecord.value === "string") {
          out.push({
            value: nestedRecord.value.trim(),
            name: String(nestedRecord.name ?? nestedRecord.value).trim(),
          });
        }
      }
    }
  }
  return out;
}

function mapCursorConfigOptions(configOptions: unknown): ProviderOptionDescriptor[] {
  if (!Array.isArray(configOptions)) return [];
  const options = configOptions.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  const descriptors: ProviderOptionDescriptor[] = [];

  const reasoning = options.find((option) => {
    const id = token(option.id);
    const name = token(option.name);
    return option.type === "select" && (id === "effort" || id === "reasoning" || name.includes("effort") || name.includes("reasoning"));
  });
  if (reasoning) {
    const levels = flattenCursorSelectOptions(reasoning).map((entry) => ({
      id: entry.value.toLowerCase(),
      label: entry.name,
      isDefault: token(reasoning.currentValue) === token(entry.value),
    }));
    if (levels.length > 0) {
      descriptors.push({
        id: "reasoning",
        label: String(reasoning.name ?? "Reasoning"),
        type: "select",
        options: levels,
        currentValue: levels.find((level) => level.isDefault)?.id,
      });
    }
  }

  const context = options.find((option) => {
    const id = token(option.id);
    const name = token(option.name);
    return option.type === "select" && (id === "context" || id === "context_size" || name.includes("context"));
  });
  if (context) {
    const windows = flattenCursorSelectOptions(context).map((entry) => ({
      id: entry.value,
      label: entry.name,
      isDefault: String(context.currentValue) === entry.value,
    }));
    if (windows.length > 0) {
      descriptors.push({
        id: "contextWindow",
        label: String(context.name ?? "Context Window"),
        type: "select",
        options: windows,
        currentValue: windows.find((item) => item.isDefault)?.id,
      });
    }
  }

  const fast = options.find((option) => {
    const id = token(option.id);
    const name = token(option.name);
    return id === "fast" || name === "fast" || name.includes("fast mode");
  });
  if (fast) {
    descriptors.push({
      id: "fastMode",
      label: String(fast.name ?? "Fast Mode"),
      type: "boolean",
      ...(typeof fast.currentValue === "boolean" ? { currentValue: fast.currentValue } : {}),
    });
  }

  const thinking = options.find((option) => {
    const id = token(option.id);
    const name = token(option.name);
    return id === "thinking" || name.includes("thinking");
  });
  if (thinking) {
    descriptors.push({
      id: "thinking",
      label: String(thinking.name ?? "Thinking"),
      type: "boolean",
      ...(typeof thinking.currentValue === "boolean" ? { currentValue: thinking.currentValue } : {}),
    });
  }

  return descriptors;
}

async function discoverCursorModelsWithBinary(command: string): Promise<DiscoveredModel[]> {
  const session = new JsonlSession(command, ["acp"], true, 12_000);
  try {
    await session.request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "webnovelstudio", version: "2.0.0" },
      clientCapabilities: { _meta: { parameterizedModelPicker: true } },
    });
    const payload = (await session.request("cursor/list_available_models", {})) as {
      models?: Array<{ value?: string; name?: string; configOptions?: unknown }>;
    };
    session.close();
    const live = (payload?.models ?? [])
      .map((entry) => {
        const id = entry.value?.trim();
        const name = entry.name?.trim();
        if (!id || !name) return null;
        const optionDescriptors = mapCursorConfigOptions(entry.configOptions);
        return {
          id,
          name,
          provider: "cursor",
          contextWindow: 200000,
          supportsThinking: optionDescriptors.some((d) => d.id === "thinking"),
          isReasoningModel: optionDescriptors.some((d) => d.id === "reasoning"),
          recommendedFor: ["drafting"] as Array<"planning" | "drafting" | "audit" | "fast">,
          ...(optionDescriptors.length > 0 ? { optionDescriptors } : {}),
        } satisfies DiscoveredModel;
      })
      .filter((model): model is DiscoveredModel => model !== null);
    return live;
  } catch {
    session.close();
    return [];
  }
}

export async function discoverCursorModels(): Promise<DiscoveredModel[]> {
  for (const binary of CURSOR_BINARIES) {
    const live = await discoverCursorModelsWithBinary(binary);
    if (live.length > 0) return live;
  }
  return CURSOR_MODEL_CATALOG;
}

export async function discoverGrokModels(): Promise<DiscoveredModel[]> {
  return GROK_MODEL_CATALOG;
}

export const FALLBACK_CATALOGS = {
  claude: CLAUDE_MODEL_CATALOG,
  codex: CODEX_MODEL_CATALOG,
  cursor: CURSOR_MODEL_CATALOG,
  grok: GROK_MODEL_CATALOG,
  opencode: OPENCODE_MODEL_CATALOG,
};

export { mergeDiscoveredModels };
