import { afterEach, describe, expect, it } from "vitest";
import {
  isModelCatalogCacheFresh,
  resetModelCatalogDiscovery,
  resolveModelCatalog,
  type ModelCatalogCachePayload,
  type ModelCatalogCacheStore,
} from "../../src/core/providers/modelDiscoveryCache.js";
import type { DiscoveredModel } from "../../src/core/providers/types.js";

const luna: DiscoveredModel = {
  id: "gpt-5.6-luna",
  name: "GPT-5.6 Luna",
  provider: "codex",
  contextWindow: 256000,
  supportsThinking: false,
  isReasoningModel: true,
  recommendedFor: ["drafting"],
  isDefault: true,
};

const cachedCatalog = { codex: [luna] };
const liveCatalog = {
  codex: [{ ...luna, name: "GPT-5.6 Luna (live)" }],
};
const fallbackCatalog = { mock: [{ ...luna, id: "mock-gpt4", name: "Mock", provider: "mock" }] };

function memoryStore(initial?: ModelCatalogCachePayload | null): ModelCatalogCacheStore & { payload: ModelCatalogCachePayload | null } {
  const store = {
    payload: initial ?? null,
    load() {
      return store.payload;
    },
    save(payload: ModelCatalogCachePayload) {
      store.payload = payload;
    },
  };
  return store;
}

afterEach(() => {
  resetModelCatalogDiscovery();
});

describe("model catalog discovery cache", () => {
  it("treats a catalog as stale after the TTL", () => {
    const payload = { discoveredAt: 1_000, data: cachedCatalog };
    expect(isModelCatalogCacheFresh(payload, 1_000 + 1_000, 5_000)).toBe(true);
    expect(isModelCatalogCacheFresh(payload, 1_000 + 6_000, 5_000)).toBe(false);
    expect(isModelCatalogCacheFresh(null, 1_000)).toBe(false);
  });

  it("returns the last discovery immediately without probing CLIs again", async () => {
    let probes = 0;
    const store = memoryStore({ discoveredAt: 10_000, data: cachedCatalog });
    const resolved = await resolveModelCatalog({
      store,
      now: 11_000,
      ttl: 30_000,
      discover: async () => {
        probes += 1;
        return liveCatalog;
      },
      fallback: fallbackCatalog,
    });

    expect(resolved.cached).toBe(true);
    expect(resolved.data.codex?.[0]?.name).toBe("GPT-5.6 Luna");
    expect(probes).toBe(0);
  });

  it("probes once when there is no cache, then saves the result", async () => {
    const store = memoryStore();
    const resolved = await resolveModelCatalog({
      store,
      now: 20_000,
      discover: async () => liveCatalog,
      fallback: fallbackCatalog,
    });

    expect(resolved.cached).toBe(false);
    expect(resolved.data.codex?.[0]?.name).toBe("GPT-5.6 Luna (live)");
    expect(store.payload?.discoveredAt).toBe(20_000);
    expect(store.payload?.data.codex?.[0]?.name).toBe("GPT-5.6 Luna (live)");
  });

  it("serves stale cache immediately and refreshes in the background", async () => {
    let release!: () => void;
    const pending = new Promise<Record<string, DiscoveredModel[]>>((resolve) => {
      release = () => resolve(liveCatalog);
    });
    const store = memoryStore({ discoveredAt: 1_000, data: cachedCatalog });

    const resolved = await resolveModelCatalog({
      store,
      now: 1_000 + 40 * 60 * 1000,
      ttl: 30 * 60 * 1000,
      discover: () => pending,
      fallback: fallbackCatalog,
    });

    expect(resolved.cached).toBe(true);
    expect(resolved.data.codex?.[0]?.name).toBe("GPT-5.6 Luna");
    expect(store.payload?.data.codex?.[0]?.name).toBe("GPT-5.6 Luna");

    release();
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.payload?.data.codex?.[0]?.name).toBe("GPT-5.6 Luna (live)");
  });

  it("falls back to the last cache when a forced refresh fails", async () => {
    const store = memoryStore({ discoveredAt: 5_000, data: cachedCatalog });
    const resolved = await resolveModelCatalog({
      refresh: true,
      store,
      now: 9_000,
      discover: async () => {
        throw new Error("cli timeout");
      },
      fallback: fallbackCatalog,
    });

    expect(resolved.cached).toBe(true);
    expect(resolved.data.codex?.[0]?.id).toBe("gpt-5.6-luna");
  });
});
