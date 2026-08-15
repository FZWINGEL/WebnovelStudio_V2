import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DiscoveredModel } from "./types.js";

export const MODEL_CATALOG_CACHE_TTL_MS = 30 * 60 * 1000;

export interface ModelCatalogCachePayload {
  discoveredAt: number;
  data: Record<string, DiscoveredModel[]>;
}

export interface ModelCatalogCacheStore {
  load(): ModelCatalogCachePayload | null;
  save(payload: ModelCatalogCachePayload): void;
}

export function createFileModelCatalogCache(filePath: string): ModelCatalogCacheStore {
  let memory: ModelCatalogCachePayload | null = null;
  return {
    load() {
      if (memory) return memory;
      try {
        if (!existsSync(filePath)) return null;
        const parsed = JSON.parse(readFileSync(filePath, "utf8")) as ModelCatalogCachePayload;
        if (
          !parsed ||
          typeof parsed.discoveredAt !== "number" ||
          !parsed.data ||
          typeof parsed.data !== "object" ||
          Array.isArray(parsed.data)
        ) {
          return null;
        }
        memory = parsed;
        return memory;
      } catch {
        return null;
      }
    },
    save(payload) {
      memory = payload;
      try {
        mkdirSync(path.dirname(filePath), { recursive: true });
        writeFileSync(filePath, JSON.stringify(payload), "utf8");
      } catch {
        // Cache writes are best-effort; the in-memory copy still speeds up this process.
      }
    },
  };
}

export function isModelCatalogCacheFresh(
  payload: ModelCatalogCachePayload | null,
  now = Date.now(),
  ttl = MODEL_CATALOG_CACHE_TTL_MS,
): boolean {
  return Boolean(payload && now - payload.discoveredAt < ttl);
}

let inflight: Promise<Record<string, DiscoveredModel[]>> | null = null;

export function resetModelCatalogDiscovery(): void {
  inflight = null;
}

async function discoverOnce(discover: () => Promise<Record<string, DiscoveredModel[]>>): Promise<Record<string, DiscoveredModel[]>> {
  if (inflight) return inflight;
  inflight = discover().finally(() => {
    inflight = null;
  });
  return inflight;
}

export async function resolveModelCatalog(input: {
  refresh?: boolean;
  store: ModelCatalogCacheStore;
  discover: () => Promise<Record<string, DiscoveredModel[]>>;
  fallback: Record<string, DiscoveredModel[]>;
  now?: number;
  ttl?: number;
}): Promise<{ data: Record<string, DiscoveredModel[]>; cached: boolean }> {
  const now = input.now ?? Date.now();
  const cached = input.store.load();

  if (!input.refresh && cached) {
    if (!isModelCatalogCacheFresh(cached, now, input.ttl ?? MODEL_CATALOG_CACHE_TTL_MS)) {
      void discoverOnce(input.discover)
        .then((data) => input.store.save({ discoveredAt: Date.now(), data }))
        .catch(() => {
          // Keep serving the last good catalog.
        });
    }
    return { data: cached.data, cached: true };
  }

  try {
    const data = await discoverOnce(input.discover);
    input.store.save({ discoveredAt: now, data });
    return { data, cached: false };
  } catch {
    if (cached) return { data: cached.data, cached: true };
    return { data: input.fallback, cached: true };
  }
}
