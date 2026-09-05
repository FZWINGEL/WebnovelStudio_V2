import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createApp } from "../../src/server/app.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import { providerRegistry } from "../../src/core/providers/index.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import type { CompletionOptions, ModelMessage } from "../../src/core/providers/types.js";
import type { z } from "zod";

class TrackingMockProvider extends MockProvider {
  readonly requestedIds: string[] = [];
  lastOptions: CompletionOptions | undefined;
  lastMessages: ModelMessage[] = [];

  override async generateStructured<T>(
    messages: ModelMessage[],
    schema: z.ZodType<T>,
    options?: CompletionOptions,
  ): Promise<T> {
    this.lastMessages = messages;
    this.lastOptions = options;
    return super.generateStructured(messages, schema, options);
  }

  override async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    this.lastMessages = messages;
    this.lastOptions = options;
    return super.generateText(messages, options);
  }
}

describe("Chapter Desk generation uses the selected provider", () => {
  const servers: Server[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  });

  it("does not invoke Claude when generating beats with Codex Luna", async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const fallback = new MockProvider();
    const { app, repos } = createApp({ db, provider: fallback });
    const server = await new Promise<Server>((resolve) => {
      const started = app.listen(0, "127.0.0.1", () => resolve(started));
    });
    servers.push(server);
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr && typeof addr === "object" ? addr.port : 0}`;

    const project = repos.projects.createProject({ title: "Provider Routing", slug: "provider-routing" });
    const bible = new StoryBibleManager(repos, fallback);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });

    const tracking = new TrackingMockProvider();
    const seen: Array<string | undefined> = [];
    vi.spyOn(providerRegistry, "get").mockImplementation((id) => {
      seen.push(id);
      tracking.requestedIds.push(id || "");
      return tracking;
    });

    const res = await fetch(`${baseUrl}/api/chapters/${chapter.id}/desk/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "codex",
        model: "gpt-5.6-luna",
        modelName: "gpt-5.6-luna",
        reasoningEffort: "max",
        optionSelections: [
          { id: "reasoningEffort", value: "max" },
          { id: "serviceTier", value: "flex" },
        ],
      }),
    });
    const json = await res.json() as { success?: boolean; error?: string; data?: unknown[] };
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);
    expect(seen).toContain("codex");
    expect(seen).not.toContain("claude");
    expect(tracking.lastOptions?.model).toBe("gpt-5.6-luna");
    expect(tracking.lastOptions?.reasoningEffort).toBe("max");
    expect(tracking.lastOptions?.optionSelections).toEqual(
      expect.arrayContaining([
        { id: "reasoningEffort", value: "max" },
        { id: "serviceTier", value: "flex" },
      ]),
    );
    db.close();
  });
});
