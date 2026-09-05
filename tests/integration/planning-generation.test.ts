import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import type { z } from "zod";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createApp } from "../../src/server/app.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import type { CompletionOptions, ModelMessage } from "../../src/core/providers/types.js";
import { providerRegistry } from "../../src/core/providers/registry.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";

class RecordingProvider extends MockProvider {
  calls: Array<{ messages: ModelMessage[]; options?: CompletionOptions }> = [];
  override async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    this.calls.push({ messages, options });
    return super.generateStructured(messages, schema, options);
  }
}

describe("planning requests retain model selection and durable history", () => {
  let db: DatabaseSync;
  let server: Server;
  afterEach(async () => {
    vi.restoreAllMocks();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    db?.close();
  });

  it("passes model/traits and exact request history through every Setup generation route", async () => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const recording = new RecordingProvider();
    const { app, repos } = createApp({ db, provider: recording });
    const project = repos.projects.createProject({ title: "Planning", slug: "planning" });
    const bible = new StoryBibleManager(repos, recording);
    bible.commitPremiseOption(project.id, (await bible.generatePremiseOptions(project.id))[0]!.id);
    recording.calls = [];
    vi.spyOn(providerRegistry, "get").mockReturnValue(recording);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.on("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/projects/${project.id}`;
    const selection = { provider: "codex", model: "gpt-5.6-luna", reasoningEffort: "max", optionSelections: [{ id: "serviceTier", value: "flex" }] };
    const requests = [
      { path: "/bible/generate", body: { count: 2 } },
      { path: "/canon/generate-characters", body: {} },
      { path: "/canon/generate-world", body: {} },
      { path: "/termbase/extract", body: { text: "Qi flows through the Dantian." } },
      { path: "/arcs/generate", body: { totalVolumes: 2 } },
      { path: "/threads/generate", body: {} },
      { path: "/outline/generate", body: { startChapter: 1, chapterCount: 1 } },
    ];
    for (const [index, request] of requests.entries()) {
      const runId = `planning-request-${index}`;
      const response = await fetch(base + request.path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...selection, ...request.body, runId }),
      });
      const body = await response.json() as { data: Array<{ source_run_id: string }>; error?: string };
      expect(response.status, body.error).toBe(200);
      expect(body.data.every((option) => option.source_run_id === runId)).toBe(true);
      const call = recording.calls.at(-1)!;
      expect(call.options).toMatchObject({ model: selection.model, reasoningEffort: "max", optionSelections: selection.optionSelections });
      const run = repos.runs.getRun(runId)!;
      expect(run.status).toBe("completed");
      expect(run.frozen_request.messages).toEqual(call.messages);
      expect(run.options).toMatchObject({ model: selection.model, reasoningEffort: "max", optionSelections: selection.optionSelections });
    }
    expect(recording.calls).toHaveLength(requests.length);
  });

  it("stops an in-flight planning provider and never persists its late candidates", async () => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const recording = new RecordingProvider();
    const { app, repos } = createApp({ db, provider: recording });
    const project = repos.projects.createProject({ title: "Stop plan", slug: "stop-plan" });
    const bible = new StoryBibleManager(repos, recording);
    bible.commitPremiseOption(project.id, (await bible.generatePremiseOptions(project.id))[0]!.id);
    let signal: AbortSignal | undefined;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const original = recording.generateStructured.bind(recording);
    vi.spyOn(recording, "generateStructured").mockImplementation(async (messages, schema, options) => {
      signal = options?.signal;
      await held;
      return original(messages, schema, options);
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.on("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
    const pending = fetch(`${base}/projects/${project.id}/arcs/generate`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runId: "cancel-planning" }),
    });
    await vi.waitFor(() => expect(signal).toBeDefined());
    const stopped = await fetch(`${base}/runs/cancel-planning/stop`, { method: "POST" });
    expect(stopped.ok).toBe(true);
    expect(signal!.aborted).toBe(true);
    release();
    expect((await pending).status).toBe(502);
    expect(repos.options.listAllOptions(project.id, "outline")).toHaveLength(0);
    expect(repos.runs.getRun("cancel-planning")?.status).toBe("cancelled");
  });
});
