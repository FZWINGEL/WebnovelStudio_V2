import path from "node:path";
import dotenv from "dotenv";
import { RECOMMENDED_MODELS, type ModelCatalogEntry } from "../core/providers/modelCatalog.js";

dotenv.config();

export type { ModelCatalogEntry };
export { RECOMMENDED_MODELS };

export const config = {
  port: parseInt(process.env.PORT || "3000", 10),
  host: process.env.HOST || "127.0.0.1",
  dbPath: process.env.DATABASE_PATH || path.resolve(process.cwd(), "webnovel_studio.db"),
  defaultProvider: process.env.DEFAULT_PROVIDER || "claude",
  openaiApiKey: process.env.OPENAI_API_KEY,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  geminiApiKey: process.env.GEMINI_API_KEY,
  openrouterApiKey: process.env.OPENROUTER_API_KEY,
  localBaseUrl: process.env.LOCAL_LLM_BASE_URL || "http://127.0.0.1:11434/v1",
};
