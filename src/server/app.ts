import express, { Express, type ErrorRequestHandler } from "express";
import cors from "cors";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createRepositories, type Repositories } from "../db/repositories/index.js";
import { getProvider, providerRegistry, type ModelProvider } from "../core/providers/index.js";
import { config, RECOMMENDED_MODELS } from "../config/index.js";
import {
  createFileModelCatalogCache,
  resolveModelCatalog,
  type ModelCatalogCacheStore,
} from "../core/providers/modelDiscoveryCache.js";
import { createProjectRoutes } from "./routes/project.routes.js";
import { createCanonRoutes } from "./routes/canon.routes.js";
import { createOutlineRoutes } from "./routes/outline.routes.js";
import { createDraftRoutes } from "./routes/draft.routes.js";
import { createExportRoutes } from "./routes/export.routes.js";
import { createPlotRoutes } from "./routes/plot.routes.js";
import { createChapterRoutes } from "./routes/chapter.routes.js";
import { createReviewRoutes } from "./routes/review.routes.js";
import { mapErrorToJson, sendMappedError } from "./errors.js";
import { getModelPickerPlaygroundHtml, registerModelPickerAssets } from "../ui/modelPicker/playgroundPage.js";
import { registerStudioPages } from "../ui/studioPage.js";
import { createStudioRoutes } from "./routes/studio.routes.js";

export { mapErrorToJson, sendMappedError };

const modelCatalogCache = createFileModelCatalogCache(
  path.join(path.dirname(config.dbPath), "model-catalog-cache.json"),
);

export interface AppOptions {
  db: DatabaseSync;
  provider?: ModelProvider;
  modelCatalogCache?: ModelCatalogCacheStore;
}

export function createApp(options: AppOptions): { app: Express; repos: Repositories } {
  const app = express();
  const repos = createRepositories(options.db);
  const provider = options.provider || getProvider();
  const catalogCache = options.modelCatalogCache ?? modelCatalogCache;

  // Middleware
  app.use(cors());
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({
      status: "healthy",
      version: "2.0.0",
      provider: provider.name,
      timestamp: new Date().toISOString(),
    });
  });

  // Models catalog (Dynamic Live Discovery + Curated Fallback)
  app.get("/api/models", async (req, res) => {
    try {
      const providerFilter = typeof req.query.provider === "string" ? req.query.provider : undefined;
      const refresh = req.query.refresh === "true";
      if (providerFilter) {
        const discovered = await providerRegistry.discoverModels(providerFilter);
        res.json({ success: true, data: discovered });
        return;
      }
      const resolved = await resolveModelCatalog({
        refresh,
        store: catalogCache,
        discover: () => providerRegistry.discoverModels(),
        fallback: RECOMMENDED_MODELS,
      });
      res.json({
        success: true,
        data: resolved.data,
        cached: resolved.cached,
      });
    } catch {
      res.json({
        success: true,
        data: RECOMMENDED_MODELS,
      });
    }
  });

  // Mount API routes
  app.use("/api", createProjectRoutes(repos, provider));
  app.use("/api", createCanonRoutes(repos, provider));
  app.use("/api", createOutlineRoutes(repos, provider));
  app.use("/api", createDraftRoutes(repos, provider));
  app.use("/api", createPlotRoutes(repos, provider));
  app.use("/api", createChapterRoutes(repos, provider));
  app.use("/api", createReviewRoutes(repos, provider));
  app.use("/api", createExportRoutes(repos));
  app.use("/api", createStudioRoutes(repos, options.db));

  registerModelPickerAssets(app);
  registerStudioPages(app);

  app.get(["/model-picker", "/playground"], (_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(getModelPickerPlaygroundHtml());
  });

  // Global 404 handler
  app.use((req, res) => {
    res.status(404).json({ success: false, error: `Route ${req.method} ${req.path} not found` });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    sendMappedError(res, err);
  };
  app.use(errorHandler);

  return { app, repos };
}
