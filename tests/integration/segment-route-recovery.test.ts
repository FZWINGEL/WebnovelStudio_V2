import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import type { Server } from "node:http";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories } from "../../src/db/repositories/index.js";
import { createApp } from "../../src/server/app.js";
import { providerRegistry, MockProvider } from "../../src/core/providers/index.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { DraftRevisionService } from "../../src/core/draft/draft-revision.service.js";
import { SegmentService } from "../../src/core/draft/segment.service.js";
import { ResumeService } from "../../src/core/draft/resume.service.js";
import type { CompletionOptions, ModelMessage, ProviderCapabilities, StreamCallbacks } from "../../src/core/providers/types.js";
import { ProviderError } from "../../src/core/providers/types.js";

class RecordedProvider extends MockProvider {
  calls = 0;
  failFirst = true;

  constructor() {
    super();
    Object.defineProperty(this, "name", { value: "recorded-segment-provider" });
  }

  override async streamText(_messages: ModelMessage[], callbacks: StreamCallbacks, _options?: CompletionOptions): Promise<string> {
    this.calls += 1;
    if (this.failFirst) {
      this.failFirst = false;
      callbacks.onToken?.("partial");
      throw new ProviderError({ kind: "network", message: "first attempt failed", retryable: true });
    }
    return "recorded provider replacement";
  }
}

class RequestProvider extends MockProvider {
  calls = 0;

  constructor() {
    super();
    Object.defineProperty(this, "name", { value: "request-provider" });
  }

  override async streamText(_messages: ModelMessage[], _callbacks: StreamCallbacks, _options?: CompletionOptions): Promise<string> {
    this.calls += 1;
    throw new Error("request provider should not be used for a recorded resume");
  }
}

const servers: Server[] = [];
const databases: DatabaseSync[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const db of databases.splice(0)) db.close();
});

describe("segment route recovery", () => {
  it("dispatches a resumed segment run to its recorded provider", async () => {
    const db = new DatabaseSync(":memory:");
    databases.push(db);
    initializeSchema(db);
    const repos = createRepositories(db);
    const bootstrapProvider = new MockProvider();
    const recorded = new RecordedProvider();
    const requestProvider = new RequestProvider();
    const recordedProviderId = "recorded-segment-provider";
    const capabilities: ProviderCapabilities = {
      streaming: true,
      structuredOutput: true,
      extendedThinking: false,
      reasoningModels: false,
    };
    providerRegistry.register({
      id: recordedProviderId,
      driverKind: "mock",
      displayName: "Recorded Segment Provider",
      isConfigured: true,
      defaultModel: "recorded-model",
      capabilities,
      adapter: recorded,
      catalog: [],
    });

    const project = repos.projects.createProject({ title: "Segment route", slug: `segment-route-${Date.now()}` });
    const bible = new StoryBibleManager(repos, bootstrapProvider);
    const premise = (await bible.generatePremiseOptions(project.id, { count: 1 }))[0]!;
    bible.commitPremiseOption(project.id, premise.id);
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
    repos.chapters.saveWorkingPlan(chapter.id, {
      title: "Segment route chapter",
      summary: "A chapter for recorded provider recovery.",
      beats: [{ id: "beat-1", order: 1, instruction: "Open the scene.", expected_characters: [], target_words: 50 }],
      target_word_count: 50,
    });
    new AuthoritativeCommitService(repos).commitChapterPlan(chapter.id);
    const parent = new DraftRevisionService(repos).saveRevision(chapter.id, {
      prose: "Original segment prose.",
      origin: "generated",
    });
    const segments = new SegmentService(repos, recorded).ensureSegments(parent.id);
    const original = await new SegmentService(repos, recorded).replaceSegment(parent.id, segments[0]!.id, {
      runId: "recorded-segment-run",
      model: "recorded-model",
    });
    expect(original.draft.is_partial).toBe(true);
    const resumed = new ResumeService(repos).createResumeRun("recorded-segment-run");

    const { app } = createApp({ db, provider: requestProvider });
    const server = await new Promise<Server>((resolve) => {
      const value = app.listen(0, "127.0.0.1", () => resolve(value));
    });
    servers.push(server);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("server did not bind");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/drafts/${parent.id}/segments/${segments[0]!.id}/replace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runId: resumed.id, model: "changed-model", instruction: "changed instruction" }),
    });

    expect(response.status).toBe(200);
    expect(recorded.calls).toBe(2);
    expect(requestProvider.calls).toBe(0);
    expect(repos.runs.getRun(resumed.id)?.provider).toBe(recordedProviderId);
  });
});
