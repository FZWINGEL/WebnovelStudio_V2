import { describe, expect, it } from "vitest";
import type { DiscoveredModel } from "../../src/core/providers/types.js";
import { buildModelPickerSearchText, scoreModelPickerSearch } from "../../src/ui/modelPicker/modelPickerSearch.js";
import { CATALOG_STORAGE_KEY } from "../../src/ui/modelPicker/modelPickerMeta.js";
import { ModelPickerState, type KeyValueStorage } from "../../src/ui/modelPicker/modelPickerState.js";
import { shortModelName } from "../../src/ui/modelPicker/providerIcons.js";

const catalog: Record<string, DiscoveredModel[]> = {
  claude: [
    {
      id: "claude-sonnet-5",
      name: "Claude Sonnet 5",
      provider: "claude",
      contextWindow: 200000,
      supportsThinking: true,
      isReasoningModel: true,
      recommendedFor: ["drafting"],
      optionDescriptors: [
        {
          id: "effort",
          label: "Reasoning",
          type: "select",
          currentValue: "high",
          options: [
            { id: "low", label: "Low" },
            { id: "high", label: "High", isDefault: true },
          ],
        },
      ],
    },
    {
      id: "claude-opus-4.7",
      name: "Claude Opus 4.7",
      provider: "claude",
      contextWindow: 200000,
      supportsThinking: true,
      isReasoningModel: true,
      recommendedFor: ["planning"],
    },
  ],
  codex: [
    {
      id: "gpt-5.6-sol",
      name: "GPT-5.6 Sol",
      provider: "codex",
      contextWindow: 400000,
      supportsThinking: false,
      isReasoningModel: true,
      recommendedFor: ["drafting"],
    },
  ],
  opencode: [
    {
      id: "claude-opus-4.7",
      name: "Claude Opus 4.7",
      provider: "opencode",
      contextWindow: 200000,
      supportsThinking: false,
      isReasoningModel: false,
      recommendedFor: ["drafting"],
    },
  ],
};

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const data = { ...initial };
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

function mockFetch(): typeof fetch {
  return (async () =>
    ({
      ok: true,
      json: async () => ({ success: true, data: catalog }),
    }) as Response) as typeof fetch;
}

async function createLoadedState(options: ConstructorParameters<typeof ModelPickerState>[0] = {}) {
  const state = new ModelPickerState({
    fetchImpl: mockFetch(),
    favoritesStorage: memoryStorage(),
    initialProvider: "claude",
    initialModel: "claude-sonnet-5",
    ...options,
  });
  await state.fetchModels();
  return state;
}

describe("shortModelName", () => {
  it("strips trailing parentheticals the way t3code prefers short trigger labels", () => {
    expect(shortModelName("Claude Sonnet 5 (Default)")).toBe("Claude Sonnet 5");
    expect(shortModelName("GPT-5.6 Sol")).toBe("GPT-5.6 Sol");
  });
});

describe("buildModelPickerSearchText", () => {
  it("builds provider-agnostic search text from generic fields", () => {
    expect(
      buildModelPickerSearchText({
        driverKind: "opencode",
        providerDisplayName: "opencode",
        name: "Claude Opus 4.7",
        subProvider: "GitHub Copilot",
      }),
    ).toBe("claude opus 4.7 github copilot opencode opencode");
  });
});

describe("scoreModelPickerSearch", () => {
  it("matches typo-tolerant multi-token queries", () => {
    expect(
      scoreModelPickerSearch(
        {
          driverKind: "opencode",
          providerDisplayName: "opencode",
          name: "Claude Opus 4.7",
          subProvider: "GitHub Copilot",
        },
        "coplt op",
      ),
    ).not.toBeNull();
  });

  it("rejects results when any query token does not match", () => {
    expect(
      scoreModelPickerSearch(
        {
          driverKind: "codex",
          providerDisplayName: "codex",
          name: "GPT-5 Codex",
        },
        "coplt op",
      ),
    ).toBeNull();
  });

  it("ranks exact token matches ahead of fuzzier matches", () => {
    const exactScore = scoreModelPickerSearch(
      {
        driverKind: "opencode",
        providerDisplayName: "opencode",
        name: "Claude Opus 4.7",
        subProvider: "GitHub Copilot",
      },
      "copilot opus",
    );
    const fuzzyScore = scoreModelPickerSearch(
      {
        driverKind: "opencode",
        providerDisplayName: "opencode",
        name: "Claude Opus 4.7",
        subProvider: "GitHub Copilot",
      },
      "coplt op",
    );

    expect(exactScore).not.toBeNull();
    expect(fuzzyScore).not.toBeNull();
    expect(exactScore!).toBeLessThan(fuzzyScore!);
  });

  it("gives favorite models a strong enough ranking boost for partial queries", () => {
    const favoriteScore = scoreModelPickerSearch(
      {
        driverKind: "claudeAgent",
        providerDisplayName: "Claude",
        name: "Claude Opus 4.7",
        isFavorite: true,
      },
      "opu",
    );
    const nonFavoriteScore = scoreModelPickerSearch(
      {
        driverKind: "cursor",
        providerDisplayName: "Cursor",
        name: "Opus 4.5",
      },
      "opu",
    );

    expect(favoriteScore).not.toBeNull();
    expect(nonFavoriteScore).not.toBeNull();
    expect(favoriteScore!).toBeLessThan(nonFavoriteScore!);
  });
});

describe("ModelPickerState t3code behavior", () => {
  it("does not commit a provider when browsing the sidebar rail", async () => {
    const changes: string[] = [];
    const state = await createLoadedState({
      onChange: (selection) => changes.push(`${selection.provider}:${selection.model}`),
    });

    state.setBrowsedSection("codex");

    expect(state.getSelectedProvider()).toBe("claude");
    expect(state.getSelectedModel()).toBe("claude-sonnet-5");
    expect(state.getBrowsedSection()).toBe("codex");
    expect(changes).toEqual([]);
    expect(state.getFilteredModels().every((item) => item.provider === "codex")).toBe(true);
  });

  it("commits provider and model together when a list row is chosen", async () => {
    const state = await createLoadedState();
    state.setBrowsedSection("codex");
    state.selectListItem(state.getFilteredModels()[0]!);

    expect(state.getSelectedProvider()).toBe("codex");
    expect(state.getSelectedModel()).toBe("gpt-5.6-sol");
    expect(state.isMenuOpen()).toBe(false);
  });

  it("searches across every provider and hides the sidebar", async () => {
    const state = await createLoadedState();
    state.setOpen(true);
    state.setSearchQuery("opus");

    expect(state.showSidebar()).toBe(false);
    expect(state.getFilteredModels().some((item) => item.provider === "opencode")).toBe(true);
    expect(state.getFilteredModels().some((item) => item.provider === "claude")).toBe(true);
  });

  it("opens on favorites when any exist, otherwise the active provider", async () => {
    const withFavorites = await createLoadedState({
      favoritesStorage: memoryStorage({
        "webnovelstudio.model-picker.favorites": JSON.stringify([
          { provider: "codex", model: "gpt-5.6-sol" },
        ]),
      }),
    });
    withFavorites.setOpen(true);
    expect(withFavorites.getBrowsedSection()).toBe("favorites");
    expect(withFavorites.getFilteredModels()).toHaveLength(1);
    expect(withFavorites.getFilteredModels()[0]?.model.id).toBe("gpt-5.6-sol");

    const withoutFavorites = await createLoadedState();
    withoutFavorites.setOpen(true);
    expect(withoutFavorites.getBrowsedSection()).toBe("claude");
  });

  it("jumps to the nth visible model with modifier+number", async () => {
    const state = await createLoadedState();
    state.setOpen(true);
    state.setBrowsedSection("claude");

    const handled = state.handlePickerKeyDown({
      key: "2",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
    });

    expect(handled).toBe("handled");
    expect(state.getSelectedModel()).toBe("claude-opus-4.7");
    expect(state.isMenuOpen()).toBe(false);
  });

  it("closes on Escape without changing the committed selection", async () => {
    const state = await createLoadedState();
    state.setOpen(true);
    state.setBrowsedSection("codex");
    state.handlePickerKeyDown({
      key: "Escape",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    });

    expect(state.isMenuOpen()).toBe(false);
    expect(state.getSelectedProvider()).toBe("claude");
    expect(state.getSelectedModel()).toBe("claude-sonnet-5");
  });

  it("defaults to Codex 5.6 Luna before discovery returns", () => {
    const state = new ModelPickerState({
      fetchImpl: mockFetch(),
      favoritesStorage: memoryStorage(),
    });
    expect(state.getSelectedProvider()).toBe("codex");
    expect(state.getSelectedModel()).toBe("gpt-5.6-luna");
  });

  it("falls back to mock when Codex is absent from the catalog", async () => {
    const state = new ModelPickerState({
      fetchImpl: (async () =>
        ({
          ok: true,
          json: async () => ({
            success: true,
            data: {
              mock: [
                {
                  id: "mock-gpt4",
                  name: "Mock Fast Engine",
                  provider: "mock",
                  contextWindow: 128000,
                  supportsThinking: false,
                  isReasoningModel: false,
                  recommendedFor: ["fast"],
                },
              ],
            },
          }),
        }) as Response) as typeof fetch,
      favoritesStorage: memoryStorage(),
      initialProvider: "codex",
      initialModel: "gpt-5.6-luna",
    });
    await state.fetchModels();
    expect(state.getSelectedProvider()).toBe("mock");
    expect(state.getSelectedModel()).toBe("mock-gpt4");
  });

  it("hydrates the last discovered catalog immediately without waiting on the network", () => {
    const state = new ModelPickerState({
      fetchImpl: (async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { ok: true, json: async () => ({ success: true, data: catalog }) } as Response;
      }) as typeof fetch,
      favoritesStorage: memoryStorage({
        [CATALOG_STORAGE_KEY]: JSON.stringify(catalog),
      }),
      initialProvider: "claude",
      initialModel: "claude-sonnet-5",
    });

    expect(state.getLoading()).toBe(false);
    expect(state.getFilteredModels().some((item) => item.model.id === "claude-sonnet-5")).toBe(true);
  });

  it("persists the discovered catalog for the next picker open", async () => {
    const storage = memoryStorage();
    const state = await createLoadedState({ favoritesStorage: storage });
    const cached = JSON.parse(storage.getItem(CATALOG_STORAGE_KEY) ?? "null") as typeof catalog;
    expect(cached.claude?.[0]?.id).toBe("claude-sonnet-5");
    expect(state.getFilteredModels().length).toBeGreaterThan(0);
  });

  it("stores per-model option selections instead of a picker thinking budget", async () => {
    const state = await createLoadedState();
    expect(state.getSelection().options).toEqual([{ id: "effort", value: "high" }]);
    expect(state.getSelection().reasoningEffort).toBe("high");
    state.setOption("effort", "low");
    expect(state.getSelection().options).toEqual([{ id: "effort", value: "low" }]);
  });
});
