import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import type { CompletionOptions, ModelMessage, ModelProvider, StreamCallbacks } from "../../src/core/providers/types.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { ChapterDrafter } from "../../src/core/draft/chapter.drafter.js";
import { ResumeService } from "../../src/core/draft/resume.service.js";
import { SegmentService } from "../../src/core/draft/segment.service.js";
import { hasActiveRunControllers, registerRunController, releaseRunController } from "../../src/server/run-controller.js";

interface Fixture {
  db: DatabaseSync;
  repos: Repositories;
  chapterId: string;
}

class TrackingProvider extends MockProvider {
  readonly calls: Array<{ messages: ModelMessage[]; options?: CompletionOptions }> = [];

  override async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    this.calls.push({ messages, options });
    return `generated-${this.calls.length}`;
  }
}

class PrefixFailureProvider extends MockProvider {
  override async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, _options?: CompletionOptions): Promise<string> {
    void messages;
    callbacks.onToken?.("partial prefix");
    throw new Error("stream disconnected");
  }
}

class PrefixThenCompleteBeatProvider extends MockProvider {
  calls = 0;

  override async streamText(_messages: ModelMessage[], callbacks: StreamCallbacks, _options?: CompletionOptions): Promise<string> {
    this.calls += 1;
    callbacks.onToken?.(`callback-prefix-${this.calls}`);
    return `complete-beat-${this.calls}`;
  }
}

class FailThenTrackSegmentProvider extends TrackingProvider {
  override async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    this.calls.push({ messages, options });
    if (this.calls.length === 1) {
      callbacks.onToken?.("failed-prefix");
      throw new Error("first segment attempt failed");
    }
    callbacks.onToken?.("callback-prefix");
    return "complete replacement";
  }
}

async function createFixture(): Promise<Fixture> {
  const db = new DatabaseSync(":memory:");
  initializeSchema(db);
  const repos = createRepositories(db);
  const provider = new MockProvider();
  const project = repos.projects.createProject({ title: "Recovery Test", slug: `recovery-${Date.now()}-${Math.random()}` });
  const bible = new StoryBibleManager(repos, provider);
  const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
  bible.commitPremiseOption(project.id, premises[0]!.id);
  const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
  repos.chapters.saveWorkingPlan(chapter.id, {
    title: "Recovery Chapter",
    summary: "A chapter used to exercise generation recovery.",
    beats: [
      { id: "beat-1", order: 1, instruction: "Open the scene.", expected_characters: [], target_words: 100 },
      { id: "beat-2", order: 2, instruction: "Escalate the conflict.", expected_characters: [], target_words: 100 },
    ],
    target_word_count: 200,
  });
  new AuthoritativeCommitService(repos).commitChapterPlan(chapter.id);
  return { db, repos, chapterId: chapter.id };
}

const openDbs: DatabaseSync[] = [];
afterEach(() => {
  for (const db of openDbs.splice(0)) db.close();
});

describe("generation lifecycle and recovery", () => {
  it("reports in-memory generation controllers while cancellation unwinds", () => {
    const runId = `controller-${Date.now()}-${Math.random()}`;
    expect(hasActiveRunControllers()).toBe(false);
    registerRunController(runId);
    expect(hasActiveRunControllers()).toBe(true);
    releaseRunController(runId);
    expect(hasActiveRunControllers()).toBe(false);
  });

  it("keeps a streamed prefix when a provider throws a plain Error", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const draft = await new ChapterDrafter(fixture.repos, new PrefixFailureProvider()).draftChapter({
      chapterId: fixture.chapterId,
      callbacks: {},
    });
    expect(draft.prose).toBe("partial prefix");
    expect(draft.is_partial).toBe(true);
    expect(fixture.repos.runs.getRun(draft.run_id!)?.status).toBe("failed");
  });

  it("does not cancel completed history when Stop arrives late", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const run = fixture.repos.runs.createRun({
      project_id: fixture.repos.chapters.getChapter(fixture.chapterId)!.project_id,
      stage: "draft",
      reference_id: fixture.chapterId,
      status: "completed",
    });
    const result = fixture.repos.runs.requestCancel(run.id)!;
    expect(result.status).toBe("completed");
    expect(result.cancel_requested_at).toBeNull();
  });

  it("resumes with the original receipt, messages, and completion options", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const provider = new TrackingProvider();
    const first = await new ChapterDrafter(fixture.repos, provider).draftChapter({
      chapterId: fixture.chapterId,
      modelName: "old-model",
      temperature: 0.15,
      optionSelections: [{ id: "serviceTier", value: "flex" }],
    });
    const original = fixture.repos.runs.getRun(first.run_id!)!;
    const oldReceipt = original.context_receipt_id!;
    const receiptCount = Number((fixture.db.prepare("SELECT COUNT(*) AS count FROM context_receipts").get() as { count: number }).count);
    fixture.repos.runs.updateStatus(original.id, "running");
    new ResumeService(fixture.repos).interruptOrphans();
    fixture.repos.chapters.saveWorkingPlan(fixture.chapterId, {
      title: "Changed after interruption",
      summary: "This must not enter the resumed request.",
      beats: [],
    });
    const resumed = new ResumeService(fixture.repos).createResumeRun(original.id);
    const resumedDraft = await new ChapterDrafter(fixture.repos, provider).draftChapter({
      chapterId: fixture.chapterId,
      runId: resumed.id,
      modelName: "new-model",
      temperature: 0.99,
    });
    expect(resumedDraft.run_id).toBe(resumed.id);
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]!.messages).toEqual(provider.calls[0]!.messages);
    expect(provider.calls[1]!.options?.model).toBe("old-model");
    expect(provider.calls[1]!.options?.temperature).toBe(0.15);
    expect(provider.calls[1]!.options?.optionSelections).toEqual([{ id: "serviceTier", value: "flex" }]);
    expect(fixture.repos.runs.getRun(resumed.id)?.context_receipt_id).toBe(oldReceipt);
    const receiptCountAfter = Number((fixture.db.prepare("SELECT COUNT(*) AS count FROM context_receipts").get() as { count: number }).count);
    expect(receiptCountAfter).toBe(receiptCount);
  });

  it("generates beat-by-beat sequentially and carries prior prose forward", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const provider = new TrackingProvider();
    const draft = await new ChapterDrafter(fixture.repos, provider).draftBeatByBeat(fixture.chapterId);
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]!.messages[1]!.content).toContain("generated-1");
    expect(draft.prose).toContain("generated-1");
    expect(draft.prose).toContain("generated-2");
    expect(fixture.repos.runs.getRun(draft.run_id!)?.status).toBe("completed");
  });

  it("keeps the complete beat response over a shorter streamed callback prefix", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const provider = new PrefixThenCompleteBeatProvider();
    const draft = await new ChapterDrafter(fixture.repos, provider).draftBeatByBeat(fixture.chapterId, {
      callbacks: { onToken: () => undefined },
    });
    expect(draft.prose).toContain("complete-beat-1");
    expect(draft.prose).toContain("complete-beat-2");
    expect(draft.prose).not.toContain("callback-prefix-1");
  });

  it("does not restart an active run and resumes the frozen beat plan", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const provider = new TrackingProvider();
    const first = await new ChapterDrafter(fixture.repos, provider).draftBeatByBeat(fixture.chapterId);
    const original = fixture.repos.runs.getRun(first.run_id!)!;
    fixture.repos.runs.updateStatus(original.id, "running");
    await expect(new ChapterDrafter(fixture.repos, provider).draftChapter({ chapterId: fixture.chapterId, runId: original.id }))
      .rejects.toThrow(/cannot be started/);
    new ResumeService(fixture.repos).interruptOrphans();
    fixture.repos.chapters.saveWorkingPlan(fixture.chapterId, {
      title: "Changed beat plan",
      summary: "The resumed run must retain the old beat instructions.",
      beats: [{ id: "new-beat", order: 1, instruction: "A changed instruction.", expected_characters: [], target_words: 100 }],
    });
    new AuthoritativeCommitService(fixture.repos).commitChapterPlan(fixture.chapterId);
    const resumed = new ResumeService(fixture.repos).createResumeRun(original.id);
    const resumedDraft = await new ChapterDrafter(fixture.repos, provider).draftBeatByBeat(fixture.chapterId, { runId: resumed.id });
    expect(resumedDraft.run_id).toBe(resumed.id);
    expect(provider.calls).toHaveLength(4);
    expect(provider.calls[2]!.messages[1]!.content).toContain("Open the scene.");
    expect(provider.calls[2]!.messages[1]!.content).not.toContain("A changed instruction.");
    expect(fixture.repos.segments.listForDraft(resumedDraft.id).map((segment) => segment.beat_id)).toEqual(["beat-1", "beat-2"]);
  });

  it("records a durable partial segment replacement without changing the parent draft", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const parent = await new ChapterDrafter(fixture.repos, new MockProvider()).draftChapter({ chapterId: fixture.chapterId });
    const before = new SegmentService(fixture.repos, new MockProvider()).ensureSegments(parent.id);
    const result = await new SegmentService(fixture.repos, new PrefixFailureProvider()).replaceSegment(parent.id, before[0]!.id, {
      runId: "segment-recovery-run",
    });
    const run = fixture.repos.runs.getRun("segment-recovery-run")!;
    expect(run.stage).toBe("segment_replacement");
    expect(run.status).toBe("failed");
    expect(run.context_receipt_id).toBeTruthy();
    expect(result.draft.parent_draft_id).toBe(parent.id);
    expect(result.draft.is_partial).toBe(true);
    expect(result.segments[0]!.prose).toBe("partial prefix");
    expect(result.segments.slice(1).map((segment) => segment.prose)).toEqual(before.slice(1).map((segment) => segment.prose));
    expect(fixture.repos.drafts.getDraft(parent.id)!.is_partial).toBe(false);
  });

  it("replays a queued segment run with its exact messages and options", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const provider = new FailThenTrackSegmentProvider();
    const parent = await new ChapterDrafter(fixture.repos, new MockProvider()).draftChapter({ chapterId: fixture.chapterId });
    const before = new SegmentService(fixture.repos, provider).ensureSegments(parent.id);
    const first = await new SegmentService(fixture.repos, provider).replaceSegment(parent.id, before[0]!.id, {
      runId: "segment-original-run",
      instruction: "Original replacement instruction",
      model: "original-model",
      temperature: 0.2,
    });
    expect(first.draft.is_partial).toBe(true);
    const original = fixture.repos.runs.getRun("segment-original-run")!;
    const resumed = new ResumeService(fixture.repos).createResumeRun(original.id);
    const originalMessages = original.frozen_request.messages;
    const originalOptions = original.options;
    const replacement = await new SegmentService(fixture.repos, provider).replaceSegment(parent.id, before[0]!.id, {
      runId: resumed.id,
      instruction: "Changed instruction must be ignored",
      model: "changed-model",
      temperature: 0.99,
    });
    expect(replacement.draft.is_partial).toBe(false);
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]!.messages).toEqual(provider.calls[0]!.messages);
    expect(provider.calls[1]!.options?.model).toBe("original-model");
    expect(provider.calls[1]!.options?.temperature).toBe(0.2);
    expect(resumed.frozen_request.messages).toEqual(originalMessages);
    expect(resumed.options).toEqual(originalOptions);
    expect(replacement.segments[0]!.prose).toBe("complete replacement");
    expect(fixture.repos.runs.getRun(resumed.id)?.status).toBe("completed");
    const lateStop = fixture.repos.runs.requestCancel(resumed.id)!;
    expect(lateStop.status).toBe("completed");
  });

  it("rejects a caller supplied run id owned by another chapter", async () => {
    const fixture = await createFixture();
    openDbs.push(fixture.db);
    const chapter = fixture.repos.chapters.createWorkspace({
      project_id: fixture.repos.chapters.getChapter(fixture.chapterId)!.project_id,
      chapter_number: 2,
    });
    const run = fixture.repos.runs.createRun({
      project_id: fixture.repos.chapters.getChapter(fixture.chapterId)!.project_id,
      stage: "draft",
      reference_id: fixture.chapterId,
      status: "queued",
    });
    await expect(new ChapterDrafter(fixture.repos, new MockProvider()).draftChapter({ chapterId: chapter.id, runId: run.id }))
      .rejects.toThrow(/does not belong/);
  });
});
