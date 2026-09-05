import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express, Request, Response } from "express";

const UI_ROOT = path.dirname(fileURLToPath(import.meta.url));

const PAGES: Record<string, { title: string; page: string; extraCss: string[] }> = {
  "/": { title: "Studio", page: "home", extraCss: [] },
  "/chapter-desk": { title: "Chapter Desk", page: "desk", extraCss: ["/ui-assets/chapterDesk/ChapterDesk.css"] },
  "/story-setup": { title: "Story Setup", page: "setup", extraCss: ["/ui-assets/storySetup/StorySetup.css"] },
  "/review-ledger": { title: "Review Ledger", page: "review", extraCss: ["/ui-assets/reviewLedger/ReviewLedger.css"] },
  "/reader": { title: "Reader", page: "reader", extraCss: ["/ui-assets/reader/Reader.css"] },
  "/playground": { title: "Playground", page: "playground", extraCss: [] },
};

const MOUNTS: Record<string, { importLine: string; call: string }> = {
  desk: {
    importLine: `import { createChapterDesk } from "/ui-assets/chapterDesk/ChapterDesk.js";`,
    call: `createChapterDesk(main, { apiBaseUrl: ctx.apiBaseUrl, projectId: ctx.projectId, chapterId: ctx.chapterId, modelName: ctx.modelName, getSelection: ctx.getSelection });`,
  },
  setup: {
    importLine: `import { createStorySetup } from "/ui-assets/storySetup/StorySetup.js";`,
    call: `createStorySetup(main, { apiBaseUrl: ctx.apiBaseUrl, projectId: ctx.projectId, getSelection: ctx.getSelection });`,
  },
  review: {
    importLine: `import { createReviewLedger } from "/ui-assets/reviewLedger/ReviewLedger.js";`,
    call: `createReviewLedger(main, { apiBaseUrl: ctx.apiBaseUrl, projectId: ctx.projectId });`,
  },
  reader: {
    importLine: `import { createReader } from "/ui-assets/reader/Reader.js";`,
    call: `createReader(main, { apiBaseUrl: ctx.apiBaseUrl, projectId: ctx.projectId });`,
  },
  home: { importLine: "", call: "" },
  playground: { importLine: "", call: "" },
};

function pageHtml(spec: { title: string; page: string; extraCss: string[] }): string {
  const mount = MOUNTS[spec.page] || { importLine: "", call: "" };
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WebnovelStudio V2 — ${spec.title}</title>
  <link rel="stylesheet" href="/ui-assets/studio/studioShell.css">
  <link rel="stylesheet" href="/model-picker-assets/ModelPicker.css">
  ${spec.extraCss.map((href) => `<link rel="stylesheet" href="${href}">`).join("\n  ")}
</head>
<body>
  <div id="app"></div>
  <script type="module">
    import { createStudioShell } from "/ui-assets/studio/studioShell.js";
    ${mount.importLine}
    createStudioShell(document.getElementById("app"), {
      page: ${JSON.stringify(spec.page)},
      mount(main, ctx) {
        ${mount.call}
      }
    });
  </script>
</body>
</html>`;
}

function rewriteBrowserImports(source: string): string {
  return source
    .replaceAll("../modelPicker/ModelPicker.js", "/model-picker-assets/ModelPicker.js")
    .replaceAll("../modelPicker/TraitsPicker.js", "/model-picker-assets/TraitsPicker.js")
    .replaceAll("../workflowKeyboard.js", "/ui-assets/workflowKeyboard.js");
}

async function transpileUiAsset(relativePath: string): Promise<string | null> {
  const sourcePathTs = path.join(UI_ROOT, relativePath.replace(/\.js$/, ".ts"));
  const sourcePathTsx = path.join(UI_ROOT, relativePath.replace(/\.js$/, ".tsx"));
  const sourcePath = existsSync(sourcePathTs) ? sourcePathTs : existsSync(sourcePathTsx) ? sourcePathTsx : null;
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
  return rewriteBrowserImports(result.outputText);
}

async function sendUiAsset(file: string, res: Response): Promise<void> {
  if (!file || file.includes("..")) {
    res.status(404).end();
    return;
  }
  const directPath = path.join(UI_ROOT, file);
  if ((file.endsWith(".css") || file.endsWith(".js")) && existsSync(directPath)) {
    const source = readFileSync(directPath, "utf8");
    res.type(file.endsWith(".css") ? "css" : "js").send(file.endsWith(".js") ? rewriteBrowserImports(source) : source);
    return;
  }
  if (file.endsWith(".js")) {
    try {
      const js = await transpileUiAsset(file);
      if (js === null) {
        res.status(404).end();
        return;
      }
      res.type("js").send(js);
    } catch {
      res.status(500).json({ success: false, error: "Unable to transpile UI asset" });
    }
    return;
  }
  res.status(404).end();
}

export function registerStudioPages(app: Express): void {
  for (const [route, spec] of Object.entries(PAGES)) {
    app.get(route, (_req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(pageHtml(spec));
    });
  }

  app.get("/ui-assets/:folder/:file", (req: Request, res: Response) => {
    void sendUiAsset(`${req.params.folder}/${req.params.file}`, res);
  });
  app.get("/ui-assets/:file", (req: Request, res: Response) => {
    void sendUiAsset(String(req.params.file), res);
  });
}
