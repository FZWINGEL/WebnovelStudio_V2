import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express, Request, Response } from "express";

const MODEL_PICKER_DIR = path.dirname(fileURLToPath(import.meta.url));
const CORE_PROVIDERS_DIR = path.resolve(MODEL_PICKER_DIR, "../../core/providers");

export function getModelPickerPlaygroundHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WebnovelStudio V2 — Model Picker</title>
  <link rel="stylesheet" href="/model-picker-assets/ModelPicker.css">
  <style>
    body {
      margin: 0;
      padding: 48px 24px;
      background: #0a0a0a;
      color: #f5f5f5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .container { max-width: 720px; width: 100%; }
    h1 { font-size: 20px; margin: 0 0 6px; font-weight: 600; letter-spacing: -0.02em; }
    p { color: color-mix(in srgb, #737373 90%, #fff); font-size: 13px; margin: 0 0 24px; }
    .demo-card {
      background: color-mix(in srgb, #0a0a0a 97%, #fff);
      border: 1px solid rgb(255 255 255 / 6%);
      border-radius: 10px;
      padding: 20px 20px 16px;
      overflow: visible;
    }
    .label {
      font-size: 11px;
      letter-spacing: 0.04em;
      color: color-mix(in srgb, #737373 90%, #fff);
      margin-bottom: 10px;
      font-weight: 500;
    }
    .composer-row {
      display: flex;
      align-items: center;
      gap: 2px;
      min-height: 44px;
      padding: 6px 8px;
      border: 1px solid rgb(255 255 255 / 8%);
      border-radius: 12px;
      background: color-mix(in srgb, #0a0a0a 94%, #fff);
      overflow: visible;
    }
    .selection-display {
      margin-top: 16px;
      background: #000;
      border: 1px solid rgb(255 255 255 / 6%);
      border-radius: 8px;
      padding: 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      color: #86efac;
    }
    .hint { margin-top: 12px; color: color-mix(in srgb, #737373 90%, #fff); font-size: 12px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="container">
    <h1>WebnovelStudio V2 — Model Picker</h1>
    <p>t3code-style picker: icon rail, favorites, fuzzy search across providers, keyboard jumps, and a separate traits menu for reasoning/thinking.</p>

    <div class="demo-card">
      <div class="label">Composer model</div>
      <div class="composer-row">
        <div id="picker-container"></div>
        <div id="traits-container"></div>
      </div>
      <div class="hint">
        Click the star rail to browse favorites without changing the current model.
        Type to search every provider. Hold Ctrl/⌘ and press 1–9 to jump. Esc closes.
        Reasoning, thinking, fast mode, and context window live in the traits menu beside the picker — the same split t3code uses.
      </div>
      <div class="selection-display" id="selection-output">Selection output will appear here...</div>
    </div>
  </div>

  <script type="module">
    import { createModelPicker } from "/model-picker-assets/ModelPicker.js";
    import { createTraitsPicker } from "/model-picker-assets/TraitsPicker.js";

    const output = document.getElementById("selection-output");
    const container = document.getElementById("picker-container");
    const traitsContainer = document.getElementById("traits-container");

    const picker = createModelPicker(container, {
      initialProvider: "codex",
      initialModel: "gpt-5.6-luna",
      onChange: (sel) => {
        output.textContent = JSON.stringify(sel, null, 2);
      }
    });

    createTraitsPicker(traitsContainer, { state: picker.state });

    picker.state.subscribe(() => {
      output.textContent = JSON.stringify(picker.state.getSelection(), null, 2);
    });
    output.textContent = JSON.stringify(picker.state.getSelection(), null, 2);
  </script>
</body>
</html>`;
}

async function transpileModelPickerAsset(filename: string): Promise<string | null> {
  const candidates = [MODEL_PICKER_DIR, CORE_PROVIDERS_DIR].map((dir) => ({
    ts: path.join(dir, filename.replace(/\.js$/, ".ts")),
    tsx: path.join(dir, filename.replace(/\.js$/, ".tsx")),
  }));
  const sourcePath =
    candidates.flatMap((item) => [item.ts, item.tsx]).find((candidate) => existsSync(candidate)) ?? null;
  if (!sourcePath) return null;

  const ts = await import("typescript");
  const source = readFileSync(sourcePath, "utf8");
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    },
    fileName: sourcePath,
  });
  return result.outputText.replaceAll("../../core/providers/", "./");
}

export function registerModelPickerAssets(app: Express): void {
  app.get("/model-picker-assets/:file", (req: Request, res: Response) => {
    void (async () => {
      const file = String(req.params.file || "");
      if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
        res.status(404).end();
        return;
      }

      const directPath = [MODEL_PICKER_DIR, CORE_PROVIDERS_DIR]
        .map((directory) => path.join(directory, file)).find((candidate) => existsSync(candidate));
      if ((file.endsWith(".css") || file.endsWith(".js")) && directPath) {
        const source = readFileSync(directPath, "utf8");
        res.type(file.endsWith(".css") ? "css" : "js").send(file.endsWith(".js") ? source.replaceAll("../../core/providers/", "./") : source);
        return;
      }

      if (file.endsWith(".js")) {
        try {
          const js = await transpileModelPickerAsset(file);
          if (js === null) {
            res.status(404).end();
            return;
          }
          res.type("js").send(js);
          return;
        } catch {
          res.status(500).json({ success: false, error: "Unable to transpile model picker asset" });
          return;
        }
      }

      res.status(404).end();
    })();
  });
}
