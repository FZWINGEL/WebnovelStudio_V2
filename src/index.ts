import { config } from "./config/index.js";
import { getDatabase } from "./db/client.js";
import { createApp } from "./server/app.js";

async function main() {
  console.log("=========================================");
  console.log("   WebnovelStudio V2 — Writing Studio    ");
  console.log("=========================================");

  const db = getDatabase();
  console.log(`[Database] Connected to SQLite at: ${config.dbPath}`);

  const { app } = createApp({ db });

  app.listen(config.port, config.host, () => {
    console.log(`[Server] Listening on http://${config.host}:${config.port}`);
    console.log(`[Studio] Home ${config.host === "127.0.0.1" ? "http" : "http"}://${config.host}:${config.port}/`);
    console.log(`[UI Playground] Isolated model picker at: http://${config.host}:${config.port}/model-picker`);
    console.log(`[Health] Check API status at: http://${config.host}:${config.port}/api/health`);
    console.log(`[Provider] Default LLM Provider: ${config.defaultProvider}`);
    console.log("-----------------------------------------");
  });
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
