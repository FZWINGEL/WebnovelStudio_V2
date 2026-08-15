import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import type { Server } from "node:http";
import { initializeSchema } from "../../src/db/client.js";
import { createApp } from "../../src/server/app.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";

describe("HTTP REST API Endpoints (Integration)", () => {
  let db: DatabaseSync;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const mockProvider = new MockProvider();
    const { app } = createApp({ db, provider: mockProvider });

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it("should respond to health check", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const json = await res.json() as { status: string; version: string; provider: string };
    expect(json.status).toBe("healthy");
    expect(json.version).toBe("2.0.0");
    expect(json.provider).toBe("mock");
  });

  it("should execute project creation, premise choice, and chapter drafting via REST API", async () => {
    // 1. Create Project
    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "The Heavenly Cauldron",
        slug: "heavenly-cauldron",
        genre: "cultivation",
      }),
    });
    expect(createRes.status).toBe(201);
    const createJson = await createRes.json() as { success: boolean; data: { id: string } };
    expect(createJson.success).toBe(true);
    const projectId = createJson.data.id;

    // 2. Generate Premise Options
    const bibleGenRes = await fetch(`${baseUrl}/api/projects/${projectId}/bible/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count: 2 }),
    });
    expect(bibleGenRes.status).toBe(200);
    const bibleGenJson = await bibleGenRes.json() as { success: boolean; data: Array<{ id: string }> };
    expect(bibleGenJson.data.length).toBeGreaterThan(0);
    const optionId = bibleGenJson.data[0]!.id;

    // 3. Select Premise Option
    const selectBibleRes = await fetch(`${baseUrl}/api/projects/${projectId}/bible/select`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId }),
    });
    expect(selectBibleRes.status).toBe(200);
    const selectBibleJson = await selectBibleRes.json() as { success: boolean; data: { is_active: boolean } };
    expect(selectBibleJson.data.is_active).toBe(true);

    // 4. Generate Chapter Outlines
    const outlineRes = await fetch(`${baseUrl}/api/projects/${projectId}/outline/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startChapter: 1, chapterCount: 1 }),
    });
    expect(outlineRes.status).toBe(200);
    const outlineJson = await outlineRes.json() as { success: boolean; data: Array<{ id: string; chapter_number: number }> };
    expect(outlineJson.data.length).toBe(1);
    const chapterId = outlineJson.data[0]!.id;

    // 5. Context Compilation Preview
    const contextRes = await fetch(`${baseUrl}/api/chapters/${chapterId}/context`);
    expect(contextRes.status).toBe(200);
    const contextJson = await contextRes.json() as { success: boolean; data: { systemPrompt: string; tokenEstimates: { totalTokens: number } } };
    expect(contextJson.data.tokenEstimates.totalTokens).toBeGreaterThan(50);

    // 6. Draft Chapter
    const draftRes = await fetch(`${baseUrl}/api/chapters/${chapterId}/draft`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(draftRes.status).toBe(200);
    const draftJson = await draftRes.json() as { success: boolean; data: { id: string; prose: string } };
    expect(draftJson.data.prose.length).toBeGreaterThan(100);
    const draftId = draftJson.data.id;

    // 7. Audit Draft
    const auditRes = await fetch(`${baseUrl}/api/drafts/${draftId}/audit`, {
      method: "POST",
    });
    expect(auditRes.status).toBe(200);
    const auditJson = await auditRes.json() as { success: boolean; data: { passed: boolean; l1_score: number } };
    expect(auditJson.data.passed).toBe(true);

    // 8. Approve Draft
    const approveRes = await fetch(`${baseUrl}/api/drafts/${draftId}/approve`, {
      method: "POST",
    });
    expect(approveRes.status).toBe(200);

    // 9. Export Novel Markdown
    const exportRes = await fetch(`${baseUrl}/api/projects/${projectId}/export?format=markdown`);
    expect(exportRes.status).toBe(200);
    const exportedMarkdown = await exportRes.text();
    expect(exportedMarkdown).toContain("Chapter 1");

    // 10. Model Picker Playground Page
    const playgroundRes = await fetch(`${baseUrl}/model-picker`);
    expect(playgroundRes.status).toBe(200);
    const playgroundHtml = await playgroundRes.text();
    expect(playgroundHtml).toContain("Model Picker");
    expect(playgroundHtml).toContain("t3code-style picker");
    expect(playgroundHtml).toContain("/model-picker-assets/ModelPicker.js");
    expect(playgroundHtml).toContain("/model-picker-assets/TraitsPicker.js");

    const cssRes = await fetch(`${baseUrl}/model-picker-assets/ModelPicker.css`);
    expect(cssRes.status).toBe(200);
    const css = await cssRes.text();
    expect(css).toContain(".mp-sidebar");
    expect(css).toContain("backdrop-filter");
    expect(css).toContain(".mp-brand-icon");
    expect(css).toContain(".tp-trigger");
    expect(css).toContain("468px");
    expect(css).toContain("scrollbar-gutter: stable");

    const jsRes = await fetch(`${baseUrl}/model-picker-assets/ModelPicker.js`);
    expect(jsRes.status).toBe(200);
    const js = await jsRes.text();
    expect(js).toContain("createModelPicker");
    expect(js).toContain("setBrowsedSection");
    expect(js).toContain("Search models...");

    const traitsRes = await fetch(`${baseUrl}/model-picker-assets/TraitsPicker.js`);
    expect(traitsRes.status).toBe(200);
    const traitsJs = await traitsRes.text();
    expect(traitsJs).toContain("createTraitsPicker");
  });
});
