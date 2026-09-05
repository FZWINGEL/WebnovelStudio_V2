import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import type { Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createApp } from "../../src/server/app.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import { CanonManager } from "../../src/core/canon/canon.manager.js";
import { TermbaseManager } from "../../src/core/terms/termbase.manager.js";
import { ArcPlanner } from "../../src/core/outline/arc.planner.js";
import { BeatGenerator } from "../../src/core/outline/beat.generator.js";
import { ChapterDrafter } from "../../src/core/draft/chapter.drafter.js";
import { MarkdownExporter } from "../../src/core/export/markdown.exporter.js";
import { TxtExporter } from "../../src/core/export/txt.exporter.js";
import { EpubExporter } from "../../src/core/export/epub.exporter.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { DraftRevisionService } from "../../src/core/draft/draft-revision.service.js";
import { DeterministicAuditor } from "../../src/core/audit/deterministic.auditor.js";
import { ApprovalService } from "../../src/core/audit/approval.service.js";
import { SettlementService } from "../../src/core/sync/settlement.service.js";
import { ContinuationService } from "../../src/core/story/continuation.service.js";
import { ContextCompiler } from "../../src/core/context/context.compiler.js";
import { LlmAuditor } from "../../src/core/audit/llm.auditor.js";
import { SegmentService } from "../../src/core/draft/segment.service.js";
import { ResumeService } from "../../src/core/draft/resume.service.js";
import { publicReceipt } from "../../src/core/context/context.receipt.js";
import { WorkflowStateSchema } from "../../src/core/models/workflow.types.js";
import { ReaderService } from "../../src/core/export/reader.service.js";
import { runTwentyChapterExperiment } from "../helpers/twenty-chapter-fixture.js";
import { ProviderError } from "../../src/core/providers/types.js";
import { applyPendingMigrations, getUserVersion, type MigrationStep } from "../../src/db/migration.runner.js";
import { DatabaseRecoveryError, WorkflowConflictError } from "../../src/db/errors.js";
import { MIGRATIONS, latestMigrationVersion } from "../../src/db/migrations/index.js";
import { backupPathFor } from "../../src/db/migration-backup.js";
import { readinessName } from "../helpers/workflow-tags.js";
import { z } from "zod";
import type { ModelMessage, CompletionOptions } from "../../src/core/providers/types.js";
import {
  cleanupTempDir,
  createPreRunnerDatabase,
  createTempDir,
  insertPreRunnerProject,
  openWorkflowDatabase,
} from "../helpers/workflow-fixture.js";

async function listenApp(db: DatabaseSync, provider = new MockProvider()): Promise<{ server: Server; baseUrl: string }> {
  const { app } = createApp({ db, provider });
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr && typeof addr === "object" ? addr.port : 0;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

/** Purpose-built settlement fixture: every proposed change is tied to prose
 * evidence, rather than asking the general mock provider to fabricate canon. */
class SettlementEvidenceProvider extends MockProvider {
  override async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    if (!messages.some((message) => message.content.includes("continuity settlement analyzer"))) {
      return super.generateStructured(messages, schema, options);
    }
    const input = JSON.parse(messages.find((message) => message.role === "user")!.content) as {
      approved_prose: string;
      relevant_threads?: Array<{ id: string; active_revision_id?: string | null }>;
    };
    const quote = input.approved_prose.trim().slice(0, 160);
    const thread = input.relevant_threads?.[0];
    return schema.parse({
      summary: {
        actual_summary: input.approved_prose.trim().slice(0, 700),
        actual_hook: input.approved_prose.trim().split(/\n\s*\n/).at(-1) || null,
        quoted_evidence: quote,
      },
      proposals: thread
        ? [{
            kind: "thread_status",
            criticality: "continuity_critical",
            payload: { thread_id: thread.id, status: "progressing" },
            quoted_evidence: quote,
            prior_revision_id: thread.active_revision_id ?? null,
          }]
        : [{
            kind: "new_entity",
            criticality: "deferrable",
            payload: { category: "item", name: "Observed chapter artifact" },
            quoted_evidence: quote,
          }],
    }) as T;
  }
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("UX workflow contract readiness", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      cleanupTempDir(dir);
    }
  });

  it(readinessName(21), () => {
    const dir = createTempDir();
    tempDirs.push(dir);
    const { dbPath, db } = createPreRunnerDatabase(dir);
    expect(getUserVersion(db)).toBe(0);
    const seeded = insertPreRunnerProject(db, {
      id: "proj-pre-runner",
      title: "Pre-runner Novel",
      slug: "pre-runner-novel",
    });
    db.close();

    const opened = openWorkflowDatabase(dbPath);
    expect(getUserVersion(opened.db)).toBe(latestMigrationVersion());
    const project = opened.repos.projects.getProject(seeded.id);
    expect(project?.title).toBe("Pre-runner Novel");
    const recorded = opened.db
      .prepare("SELECT version, name FROM schema_migrations ORDER BY version ASC")
      .all() as Array<{ version: number; name: string }>;
    expect(recorded.map((row) => row.version)).toEqual(MIGRATIONS.map((step) => step.version));
    opened.close();
  });

  it(readinessName(23), () => {
    const dir = createTempDir();
    tempDirs.push(dir);
    const { dbPath, db } = createPreRunnerDatabase(dir);
    insertPreRunnerProject(db, {
      id: "proj-backup",
      title: "Backup Novel",
      slug: "backup-novel",
    });
    db.close();

    const failingDb = new DatabaseSync(dbPath);
    const failingSteps: MigrationStep[] = [
      {
        version: 1,
        name: "intentional-failure",
        up(target) {
          target.exec("CREATE TABLE IF NOT EXISTS boom (id TEXT PRIMARY KEY)");
          target.exec("INSERT INTO boom (id) VALUES ('partial')");
          throw new Error("intentional migration failure");
        },
      },
    ];

    expect(() => applyPendingMigrations(failingDb, failingSteps, { dbPath })).toThrow(DatabaseRecoveryError);
    expect(fs.existsSync(backupPathFor(dbPath))).toBe(true);
    expect(getUserVersion(failingDb)).toBe(0);
    const partial = failingDb.prepare("SELECT name FROM sqlite_master WHERE name = 'boom'").get();
    expect(partial).toBeUndefined();
    const preserved = failingDb.prepare("SELECT title FROM projects WHERE id = 'proj-backup'").get() as { title: string };
    expect(preserved.title).toBe("Backup Novel");
    failingDb.close();

    const recovered = openWorkflowDatabase(dbPath);
    expect(getUserVersion(recovered.db)).toBe(latestMigrationVersion());
    expect(recovered.repos.projects.getProject("proj-backup")?.title).toBe("Backup Novel");
    const versionAfterFirst = getUserVersion(recovered.db);
    initializeSchema(recovered.db, { dbPath });
    expect(getUserVersion(recovered.db)).toBe(versionAfterFirst);
    recovered.close();
  });

  it(readinessName(1), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Authority Gate", slug: "authority-gate" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);

    const arcPlanner = new ArcPlanner(repos, provider);
    const termManager = new TermbaseManager(repos, provider);
    const beatGenerator = new BeatGenerator(repos, provider);

    await arcPlanner.generateArcOptions(project.id, 2);
    expect(repos.plot.listArcs(project.id)).toHaveLength(0);

    await termManager.generateTermOptions(project.id, "Qi gathers in the Dantian.");
    expect(repos.termbase.listTerms(project.id)).toHaveLength(0);

    await beatGenerator.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = repos.chapters.getChapterByNumber(project.id, 1);
    expect(chapter?.active_plan_revision_id).toBeNull();
    expect(repos.revisions.listForTarget("chapter_plan", chapter!.id)).toHaveLength(0);

    db.close();
  });

  it(readinessName(2), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Plan Preserve", slug: "plan-preserve" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);

    const beats = new BeatGenerator(repos, provider);
    const first = await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = beats.commitChapterPlanOption(project.id, first[0]!.id);
    const acceptedId = chapter.active_plan_revision_id;
    const acceptedTitle = chapter.title;

    await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const after = repos.chapters.getChapter(chapter.id)!;
    expect(after.active_plan_revision_id).toBe(acceptedId);
    expect(after.title).toBe(acceptedTitle);
    db.close();
  });

  it(readinessName(12), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const commit = new AuthoritativeCommitService(repos);
    const project = repos.projects.createProject({ title: "History", slug: "history-novel" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);

    const canon = new CanonManager(repos, provider);
    const chars = await canon.generateCharacterOptions(project.id);
    const first = canon.commitCharacterOption(project.id, chars[0]!.id);
    const firstRevisionId = first.active_revision_id;
    commit.editCanon(first.id, { power_level: "Foundation Establishment" });
    const history = repos.revisions.listForTarget("canon_entity", first.id);
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(repos.revisions.getRevision(firstRevisionId!)?.payload.name).toBe("Han Chen");
    expect(history[0]!.id).toBe(firstRevisionId);
    db.close();
  });

  it(readinessName(16), () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const project = repos.projects.createProject({ title: "Export Gate", slug: "export-gate" });
    const chapter = repos.chapters.createChapter({
      project_id: project.id,
      chapter_number: 1,
      title: "Unapproved",
      summary: "Not approved yet",
    });
    repos.chapters.createDraft({
      chapter_id: chapter.id,
      prose: "Secret unapproved prose that must never leak.",
      word_count: 6,
      model_name: "mock",
    });

    const md = new MarkdownExporter(repos);
    const txt = new TxtExporter(repos);
    expect(() => md.exportChapterMarkdown(chapter.id)).toThrow(WorkflowConflictError);
    expect(() => md.exportFullNovelMarkdown(project.id)).toThrow(WorkflowConflictError);
    const partial = md.exportProject(project.id, { partial: true });
    expect(partial.omittedChapterNumbers).toEqual([1]);
    expect(partial.content).not.toContain("Secret unapproved prose");
    expect(txt.exportProject(project.id, { partial: true }).content).not.toContain("Secret unapproved prose");
    db.close();
  });

  it(readinessName(19), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const { server, baseUrl } = await listenApp(db, provider);
    const project = repos.projects.createProject({ title: "Manual Edit", slug: "manual-edit" });
    const commit = new AuthoritativeCommitService(repos);
    const created = commit.commitCanonPayload(project.id, {
      category: "character",
      name: "Han Chen",
      power_level: "Qi Condensation Layer 4",
    });
    const entityId = created.target_id;
    const prior = created.id;

    const editRes = await fetch(`${baseUrl}/api/canon/${entityId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ power_level: "Qi Condensation Layer 5" }),
    });
    expect(editRes.status).toBe(200);
    expect(repos.revisions.getRevision(prior)?.payload.power_level).toBe("Qi Condensation Layer 4");

    const delRes = await fetch(`${baseUrl}/api/canon/${entityId}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);
    const retired = repos.canon.getEntity(entityId);
    expect(retired?.retired_at).toBeTruthy();
    expect(repos.revisions.listForTarget("canon_entity", entityId).length).toBeGreaterThanOrEqual(2);

    const term = new TermbaseManager(repos, provider).addTerm({
      project_id: project.id,
      concept_id: "qi",
      category: "general",
      english_translation: "Qi",
    });
    const termPrior = term.active_revision_id!;
    await fetch(`${baseUrl}/api/termbase/${term.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ english_translation: "True Qi" }),
    });
    expect(repos.revisions.getRevision(termPrior)?.payload.english_translation).toBe("Qi");
    await fetch(`${baseUrl}/api/termbase/${term.id}`, { method: "DELETE" });
    expect(repos.termbase.getTerm(term.id)?.retired_at).toBeTruthy();
    expect(repos.revisions.listForTarget("term", term.id).length).toBeGreaterThanOrEqual(1);

    await closeServer(server);
    db.close();
  });

  it(readinessName(22), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Never Delete", slug: "never-delete" });
    const bible = new StoryBibleManager(repos, provider);
    const first = await bible.generatePremiseOptions(project.id, { count: 2 });
    const firstRun = first[0]!.source_run_id;
    const second = await bible.generatePremiseOptions(project.id, { count: 2 });
    expect(repos.options.listAllOptions(project.id, "premise")).toHaveLength(first.length + second.length);
    const latest = repos.options.listOptions(project.id, "premise");
    expect(latest.every((opt) => opt.source_run_id === second[0]!.source_run_id)).toBe(true);
    expect(latest[0]!.source_run_id).not.toBe(firstRun);
    expect(repos.options.listOptionsByRun(project.id, "premise", firstRun!)).toHaveLength(first.length);
    db.close();
  });

  it(readinessName(24), () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const project = repos.projects.createProject({ title: "Workspace", slug: "workspace-shell" });
    const thread = repos.plot.createThread({
      project_id: project.id,
      title: "Cauldron Mystery",
      description: "Origin of the shard",
    });
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
    expect(chapter.active_plan_revision_id).toBeNull();
    repos.chapters.saveWorkingPlan(chapter.id, {
      title: "Slag Pits",
      summary: "Han Chen finds the shard.",
      beats: [{ id: "b1", order: 1, instruction: "Open on heat.", expected_characters: ["Han Chen"], target_words: 400 }],
      active_plot_thread_ids: [thread.id],
    });
    expect(repos.revisions.listForTarget("chapter_plan", chapter.id)).toHaveLength(0);
    const working = repos.chapters.getChapter(chapter.id)!;
    expect(working.working_plan_json).toMatchObject({ title: "Slag Pits" });
    expect((working.working_plan_json as { active_plot_thread_ids: string[] }).active_plot_thread_ids).toEqual([thread.id]);

    const commit = new AuthoritativeCommitService(repos);
    const revision = commit.commitChapterPlan(chapter.id);
    const committed = repos.chapters.getChapter(chapter.id)!;
    expect(committed.active_plan_revision_id).toBe(revision.id);
    expect(repos.revisions.listForTarget("chapter_plan", chapter.id)).toHaveLength(1);
    db.close();
  });

  it(readinessName(7), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    provider.streamDelayMs = 20;
    const project = repos.projects.createProject({ title: "Cancel Partial", slug: "cancel-partial" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const beats = new BeatGenerator(repos, provider);
    const plans = await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = beats.commitChapterPlanOption(project.id, plans[0]!.id);
    const drafter = new ChapterDrafter(repos, provider);
    const controller = new AbortController();
    const pending = drafter.draftChapter({
      chapterId: chapter.id,
      callbacks: { onToken: () => undefined },
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    controller.abort();
    const draft = await pending;
    expect(draft.is_partial).toBe(true);
    const run = repos.runs.getRun(draft.run_id!)!;
    expect(run.status).toBe("cancelled");
    expect(() => repos.chapters.approveDraft(draft.id)).toThrow(WorkflowConflictError);
    db.close();
  });

  it(readinessName(13), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Save Revision", slug: "save-revision" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const beats = new BeatGenerator(repos, provider);
    const plans = await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = beats.commitChapterPlanOption(project.id, plans[0]!.id);
    const drafter = new ChapterDrafter(repos, provider);
    const parent = await drafter.draftChapter({ chapterId: chapter.id });
    repos.chapters.updateDraftAudit(parent.id, { passed: true, l1_score: 90, issues: [], word_count: 10, target_word_count: 2000, summary: "ok" });
    const service = new DraftRevisionService(repos);
    service.saveWorkingProse(chapter.id, parent.prose + " extra sentence.");
    expect(repos.drafts.listDraftsForChapter(chapter.id)).toHaveLength(1);
    const child = service.saveRevision(chapter.id, { origin: "hand_edited" });
    expect(child.parent_draft_id).toBe(parent.id);
    expect(child.id).not.toBe(parent.id);
    expect(repos.chapters.getDraft(parent.id)?.audit_summary).toBeNull();
    db.close();
  });

  it(readinessName(25), () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const project = repos.projects.createProject({ title: "Working Copy", slug: "working-copy" });
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
    const service = new DraftRevisionService(repos);
    service.saveWorkingProse(chapter.id, "typed buffer only");
    expect(repos.drafts.listDraftsForChapter(chapter.id)).toHaveLength(0);
    expect(repos.drafts.getWorkingProse(chapter.id).prose).toBe("typed buffer only");
    const saved = service.saveRevision(chapter.id);
    expect(repos.drafts.listDraftsForChapter(chapter.id)).toHaveLength(1);
    expect(saved.origin).toBe("hand_edited");
    expect(saved.is_partial).toBe(false);
    db.close();
  });

  it(readinessName(26), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Cancel Wins", slug: "cancel-wins" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const beats = new BeatGenerator(repos, provider);
    const plans = await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = beats.commitChapterPlanOption(project.id, plans[0]!.id);
    const run = repos.runs.createRun({
      project_id: project.id,
      stage: "draft",
      reference_id: chapter.id,
      status: "running",
    });
    repos.runs.requestCancel(run.id);
    const drafter = new ChapterDrafter(repos, provider);
    const draft = await drafter.draftChapter({ chapterId: chapter.id, runId: run.id });
    const finalized = repos.runs.getRun(run.id)!;
    expect(finalized.status).toBe("cancelled");
    expect(draft.is_partial).toBe(true);
    db.close();
  });

  it(readinessName(27), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const failing: MockProvider = new MockProvider();
    failing.streamText = async () => {
      throw new ProviderError({
        kind: "non_zero_exit",
        message: "cli exited 1",
        retryable: true,
        exitCode: 1,
        stdout: "partial stdout from cli",
      });
    };
    const project = repos.projects.createProject({ title: "CLI Fail", slug: "cli-fail" });
    const bible = new StoryBibleManager(repos, failing);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const beats = new BeatGenerator(repos, failing);
    const plans = await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = beats.commitChapterPlanOption(project.id, plans[0]!.id);
    const drafter = new ChapterDrafter(repos, failing);
    const draft = await drafter.draftChapter({ chapterId: chapter.id, callbacks: { onToken: () => undefined } });
    expect(draft.is_partial).toBe(true);
    expect(draft.prose).toContain("partial stdout");
    expect(repos.runs.getRun(draft.run_id!)!.status).toBe("failed");
    expect(() => repos.chapters.approveDraft(draft.id)).toThrow(WorkflowConflictError);

    if (process.platform === "win32") {
      const { spawn } = await import("node:child_process");
      const child = spawn("node", ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true });
      expect(child.pid).toBeTruthy();
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    db.close();
  });

  async function draftedChapter() {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Gate Novel", slug: `gate-${Math.random().toString(16).slice(2)}` });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const canon = new CanonManager(repos, provider);
    const chars = await canon.generateCharacterOptions(project.id);
    canon.commitCharacterOption(project.id, chars[0]!.id);
    const beats = new BeatGenerator(repos, provider);
    const plans = await beats.generateChapterPlanOptions(project.id, { startChapter: 1, chapterCount: 1 });
    const chapter = beats.commitChapterPlanOption(project.id, plans[0]!.id);
    const drafter = new ChapterDrafter(repos, provider);
    const draft = await drafter.draftChapter({ chapterId: chapter.id });
    return { db, repos, provider, project, chapter, draft };
  }

  it(readinessName(4), async () => {
    const setup = await draftedChapter();
    const approval = new ApprovalService(setup.repos);
    expect(() => approval.approveDraft(setup.draft.id)).toThrow(WorkflowConflictError);
    const l1 = new DeterministicAuditor(setup.repos);
    l1.persistForDraft(setup.draft.id);
    const service = new DraftRevisionService(setup.repos);
    service.saveWorkingProse(setup.chapter.id, setup.draft.prose + " edited.");
    const child = service.saveRevision(setup.chapter.id);
    expect(() => approval.approveDraft(child.id)).toThrow(WorkflowConflictError);
    const fresh = await draftedChapter();
    new DeterministicAuditor(fresh.repos).persistForDraft(fresh.draft.id);
    new AuthoritativeCommitService(fresh.repos).commitCanonPayload(fresh.project.id, {
      category: "character",
      name: "Input Changer",
    });
    expect(() => new ApprovalService(fresh.repos).approveDraft(fresh.draft.id)).toThrow(WorkflowConflictError);
    setup.db.close();
    fresh.db.close();
  });

  it(readinessName(5), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const project = repos.projects.createProject({ title: "Waiver", slug: "waiver-gate" });
    new TermbaseManager(repos, new MockProvider()).addTerm({
      project_id: project.id,
      concept_id: "qi",
      category: "general",
      english_translation: "Qi",
      forbidden_substitutions: ["magic energy"],
    });
    const chapter = repos.chapters.createChapter({
      project_id: project.id,
      chapter_number: 1,
      title: "Hard Finding",
      summary: "Uses a forbidden substitution.",
    });
    const draft = repos.drafts.createDraft({
      chapter_id: chapter.id,
      prose: "He channeled magic energy through his meridians until the magic energy overflowed.",
      word_count: 12,
      model_name: "mock",
      origin: "hand_edited",
    });
    new DeterministicAuditor(repos).persistForDraft(draft.id);
    const approval = new ApprovalService(repos);
    expect(() => approval.approveDraft(draft.id)).toThrow(WorkflowConflictError);
    const run = repos.audits.latestL1(draft.id)!;
    const blocker = repos.audits.listFindings(run.id).find((f) => f.severity === "blocker")!;
    const waiver = repos.audits.addWaiver(blocker.id, "Author accepts this register exception.");
    expect(approval.approveDraft(draft.id, draft.id, [waiver.id]).is_approved).toBe(true);
    db.close();
  });

  it(readinessName(9), async () => {
    const setup = await draftedChapter();
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    new ApprovalService(setup.repos).approveDraft(setup.draft.id);
    const result = await new SettlementService(setup.repos, new SettlementEvidenceProvider()).analyze(setup.chapter.id, setup.draft.id);
    expect(result.proposals.length).toBeGreaterThan(0);
    expect(result.proposals.every((p) => p.source_draft_id === setup.draft.id && p.quoted_evidence && p.decision === "pending")).toBe(true);
    setup.db.close();
  });

  it(readinessName(10), async () => {
    const setup = await draftedChapter();
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    new ApprovalService(setup.repos).approveDraft(setup.draft.id);
    const settlement = new SettlementService(setup.repos, setup.provider);
    const continuation = new ContinuationService(setup.repos, setup.provider);
    await settlement.analyze(setup.chapter.id, setup.draft.id);
    expect(() => continuation.continueFrom(setup.chapter.id)).toThrow(WorkflowConflictError);
    const summary = setup.repos.settlements.listForChapter(setup.chapter.id).find((p) => p.kind === "summary")!;
    settlement.decide(summary.id, "rejected", "not accurate");
    expect(() => continuation.continueFrom(setup.chapter.id)).toThrow(WorkflowConflictError);
    setup.db.close();
  });

  it(readinessName(18), async () => {
    const setup = await draftedChapter();
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    new ApprovalService(setup.repos).approveDraft(setup.draft.id);
    new SettlementService(setup.repos, setup.provider).commitManualSummary(setup.chapter.id, {
      actual_summary: "Han Chen bound the shard in secret.",
      actual_hook: "The cauldron turned.",
    });
    const next = setup.repos.chapters.createWorkspace({ project_id: setup.project.id, chapter_number: 2 });
    setup.repos.chapters.saveWorkingPlan(next.id, {
      title: "Chapter 2",
      summary: "placeholder",
      beats: [{ id: "b", order: 1, instruction: "Continue.", expected_characters: [], target_words: 200 }],
    });
    new AuthoritativeCommitService(setup.repos).commitChapterPlan(next.id);
    const compiled = new ContextCompiler(setup.repos).compileChapterContext(next.id);
    expect(compiled.fullCompiledUserPrompt).toContain("Han Chen bound the shard in secret.");
    expect(compiled.fullCompiledUserPrompt).not.toContain(setup.chapter.summary);
    setup.db.close();
  });

  it(readinessName(20), async () => {
    const setup = await draftedChapter();
    const commit = new AuthoritativeCommitService(setup.repos);
    const thread = commit.createThread(setup.project.id, {
      title: "Cauldron origin",
      description: "Who forged the vessel",
    }).thread;
    setup.repos.chapters.saveWorkingPlan(setup.chapter.id, {
      title: setup.chapter.title,
      summary: setup.chapter.summary,
      beats: setup.chapter.beats,
      active_plot_thread_ids: [thread.id],
    });
    commit.commitChapterPlan(setup.chapter.id);
    expect(setup.repos.chapters.getChapter(setup.chapter.id)!.active_plot_thread_ids).toContain(thread.id);
    commit.editThread(thread.id, { status: "progressing" });
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    new ApprovalService(setup.repos).approveDraft(setup.draft.id);
    const result = await new SettlementService(setup.repos, new SettlementEvidenceProvider()).analyze(setup.chapter.id, setup.draft.id);
    expect(result.proposals.some((p) => p.kind === "thread_status" && p.payload.thread_id === thread.id)).toBe(true);
    setup.db.close();
  });

  it(readinessName(28), async () => {
    const setup = await draftedChapter();
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    new ApprovalService(setup.repos).approveDraft(setup.draft.id);
    const settlement = new SettlementService(setup.repos, setup.provider);
    expect((await settlement.analyze(setup.chapter.id, setup.draft.id, "unavailable")).status).toBe("unavailable");
    const critical = settlement.addManualProposal(setup.chapter.id, {
      kind: "new_entity",
      payload: { category: "item", name: "Manual Relic" },
      quoted_evidence: "typed by author",
      criticality: "continuity_critical",
    });
    expect(() => settlement.decide(critical.id, "rejected")).toThrow(WorkflowConflictError);
    settlement.decide(critical.id, "rejected", "Prior state still holds.");
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "Manual actual summary.", actual_hook: "hook" });
    expect(new ContinuationService(setup.repos, setup.provider).continueFrom(setup.chapter.id).chapter_number).toBe(2);
    setup.db.close();
  });

  it(readinessName(29), async () => {
    const setup = await draftedChapter();
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    new ApprovalService(setup.repos).approveDraft(setup.draft.id);
    const settlement = new SettlementService(setup.repos, setup.provider);
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "Settled events.", actual_hook: "hook" });
    const continuation = new ContinuationService(setup.repos, setup.provider);
    const next = continuation.continueFrom(setup.chapter.id);
    setup.repos.chapters.saveWorkingPlan(next.id, {
      title: "Chapter 2",
      summary: "later",
      beats: [{ id: "b", order: 1, instruction: "Go on.", expected_characters: [], target_words: 200 }],
    });
    new AuthoritativeCommitService(setup.repos).commitChapterPlan(next.id);
    const laterDraft = await new ChapterDrafter(setup.repos, setup.provider).draftChapter({ chapterId: next.id });
    new DeterministicAuditor(setup.repos).persistForDraft(laterDraft.id);
    new ApprovalService(setup.repos).approveDraft(laterDraft.id);
    continuation.reopen(setup.chapter.id);
    settlement.commitManualSummary(setup.chapter.id, { actual_summary: "Changed after reopen.", actual_hook: "new hook" });
    expect(setup.repos.chapters.getChapter(next.id)?.approved_draft_id).toBe(laterDraft.id);
    expect((setup.repos.projects.getProject(setup.project.id) as { continuity_dirty_from_chapter?: number }).continuity_dirty_from_chapter).toBe(2);
    expect(() => continuation.continueFrom(next.id)).toThrow(WorkflowConflictError);
    setup.db.close();
  });

  it(readinessName(17), async () => {
    const setup = await draftedChapter();
    const run = setup.repos.runs.getRun(setup.draft.run_id!)!;
    const receipt = setup.repos.runs.getReceipt(run.context_receipt_id!)!;
    const viewed = publicReceipt(receipt);
    expect(viewed.systemMessage.length).toBeGreaterThan(20);
    expect(viewed.userMessage.length).toBeGreaterThan(20);
    expect(viewed.providerOptions).toBeTruthy();
    expect(viewed.includedSources.length).toBeGreaterThan(0);
    expect(viewed.droppedSources.length).toBeGreaterThan(0);
    expect(viewed.droppedSources.every((s) => s.dropReason || s.reason)).toBe(true);
    const frozen = JSON.stringify(viewed);
    setup.repos.chapters.saveWorkingPlan(setup.chapter.id, {
      title: "Mutated after freeze",
      summary: "Should not rewrite the receipt",
      beats: setup.chapter.beats,
    });
    expect(JSON.stringify(publicReceipt(setup.repos.runs.getReceipt(receipt.id)!))).toBe(frozen);
    expect(run.context_receipt_id).toBe(receipt.id);
    setup.db.close();
  });

  it(readinessName(30), async () => {
    const setup = await draftedChapter();
    const { server, baseUrl } = await listenApp(setup.db, setup.provider);
    const res = await fetch(`${baseUrl}/api/chapters/${setup.chapter.id}/workflow-state`);
    expect(res.status).toBe(200);
    const json = await res.json() as { data: unknown };
    const state = WorkflowStateSchema.parse(json.data);
    expect(state.generation).toBeDefined();
    expect(state.plan).toBe("committed");
    expect(state.draft).toBe("candidate");
    expect(state.audit).toBe("required");
    expect(state.settlement).toBe("not_started");
    expect(state.continuity).toBe("clean");
    expect(Array.isArray(state.reasons)).toBe(true);
    expect((json.data as { combinedState?: unknown }).combinedState).toBeUndefined();
    await closeServer(server);
    setup.db.close();
  });

  it(readinessName(3), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Independent Commit", slug: "independent-commit" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const canon = new CanonManager(repos, provider);
    const batch = await canon.generateCharacterOptions(project.id);
    expect(batch.length).toBeGreaterThanOrEqual(2);
    const first = canon.commitCharacterOption(project.id, batch[0]!.id);
    const second = canon.commitCharacterOption(project.id, batch[1]!.id);
    expect(first.id).not.toBe(second.id);
    expect(repos.options.getOption(batch[0]!.id)?.status).toBe("committed");
    expect(repos.options.getOption(batch[1]!.id)?.status).toBe("committed");
    expect(repos.canon.listEntities(project.id).filter((e) => e.category === "character").length).toBeGreaterThanOrEqual(2);
    db.close();
  });

  it(readinessName(14), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const project = repos.projects.createProject({ title: "Supersede", slug: "supersede-options" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const canon = new CanonManager(repos, provider);
    const batch = await canon.generateCharacterOptions(project.id);
    canon.commitCharacterOption(project.id, batch[0]!.id);
    await canon.generateCharacterOptions(project.id);
    expect(repos.options.getOption(batch[0]!.id)?.status).toBe("committed");
    expect(repos.options.getOption(batch[1]!.id)?.status).toBe("superseded");
    const latest = repos.options.listOptions(project.id, "character");
    expect(latest.every((opt) => opt.status === "active")).toBe(true);
    expect(latest.some((opt) => opt.id === batch[0]!.id)).toBe(false);
    expect(repos.options.listAllOptions(project.id, "character").some((opt) => opt.id === batch[0]!.id)).toBe(true);
    db.close();
  });

  it(readinessName(6), async () => {
    const setup = await draftedChapter();
    const l2 = new LlmAuditor(setup.repos, setup.provider);
    const skipped = l2.recordSkip(setup.draft.id);
    expect(skipped.status).toBe("not_run");
    expect(skipped.status).not.toBe("passed");
    setup.provider.structuredMode = "parse_fail";
    const parseFail = await l2.auditDraft(setup.draft.id);
    expect(["unavailable", "failed"]).toContain(parseFail.status);
    expect(parseFail.status).not.toBe("passed");
    setup.provider.structuredMode = "throw";
    const providerFail = await l2.auditDraft(setup.draft.id);
    expect(["unavailable", "failed"]).toContain(providerFail.status);
    expect(providerFail.status).not.toBe("passed");
    setup.provider.structuredMode = "ok";
    const ok = await l2.auditDraft(setup.draft.id);
    expect(["passed", "issues_found"]).toContain(ok.status);
    setup.db.close();
  });

  it(readinessName(8), async () => {
    const setup = await draftedChapter();
    const segments = new SegmentService(setup.repos, setup.provider);
    const before = segments.ensureSegments(setup.draft.id);
    expect(before.length).toBeGreaterThan(1);
    const kept = before.slice(1).map((s) => s.prose);
    new DeterministicAuditor(setup.repos).persistForDraft(setup.draft.id);
    const replaced = await segments.replaceSegment(setup.draft.id, before[0]!.id);
    expect(replaced.draft.id).not.toBe(setup.draft.id);
    expect(setup.repos.chapters.getDraft(setup.draft.id)?.audit_summary).toBeNull();
    expect(setup.repos.audits.latestL1(replaced.draft.id)).toBeNull();
    expect(replaced.segments[0]!.prose).not.toBe(before[0]!.prose);
    expect(replaced.segments.slice(1).map((s) => s.prose)).toEqual(kept);
    expect(replaced.segments[0]!.parent_segment_id).toBe(before[0]!.id);
    setup.db.close();
  });

  it(readinessName(11), async () => {
    const setup = await draftedChapter();
    const original = setup.repos.runs.getRun(setup.draft.run_id!)!;
    setup.repos.runs.updateStatus(original.id, "running");
    const interrupted = new ResumeService(setup.repos).interruptOrphans();
    expect(interrupted).toBeGreaterThanOrEqual(1);
    expect(setup.repos.runs.getRun(original.id)?.status).toBe("interrupted");
    const resumed = new ResumeService(setup.repos).createResumeRun(original.id);
    expect(resumed.status).toBe("queued");
    expect(resumed.resumed_from_run_id).toBe(original.id);
    expect(resumed.context_receipt_id).toBe(original.context_receipt_id);
    expect(resumed.frozen_request).toEqual(original.frozen_request);
    expect(resumed.id).not.toBe(original.id);
    expect(setup.repos.runs.getRun(resumed.id)?.status).not.toBe("running");
    setup.db.close();
  });

  it(readinessName(15), async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new MockProvider();
    const result = await runTwentyChapterExperiment(repos, provider);
    expect(result.chapters.map((c) => c.chapter_number)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(result.chapters.every((c) => c.approved_draft_id && c.accepted_summary_revision_id)).toBe(true);
    expect(result.leftoverPremiseCount).toBeGreaterThan(1);
    expect(repos.plot.listThreads(result.project.id).some((t) => t.id === result.thread.id)).toBe(true);
    expect(repos.revisions.listForTarget("canon_entity", result.characters[0]!.id).length).toBeGreaterThanOrEqual(2);
    expect(repos.options.listAllOptions(result.project.id, "premise").length).toBe(result.leftoverPremiseCount);
    const reader = new ReaderService(repos).listApproved(result.project.id);
    expect(reader.chapters).toHaveLength(20);
    expect(reader.omittedChapterNumbers).toEqual([]);
    db.close();
  });
});

describe("Committed story creation pipeline", () => {
  it("commits candidates before drafting and exporting", async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos: Repositories = createRepositories(db);
    const provider = new MockProvider();

    const project = repos.projects.createProject({
      title: "Path of the Azure Cauldron",
      slug: "azure-cauldron",
      genre: "cultivation",
      inspiration_tradition: "translated_cultivation",
    });

    const bibleManager = new StoryBibleManager(repos, provider);
    const premiseOptions = await bibleManager.generatePremiseOptions(project.id, { count: 2 });
    const selectedBible = bibleManager.commitPremiseOption(project.id, premiseOptions[0]!.id);
    expect(selectedBible.is_active).toBe(true);

    const canonManager = new CanonManager(repos, provider);
    const charOptions = await canonManager.generateCharacterOptions(project.id);
    const protagonist = canonManager.commitCharacterOption(project.id, charOptions[0]!.id);
    expect(protagonist.name).toBe("Han Chen");

    const worldOptions = await canonManager.generateWorldOptions(project.id);
    canonManager.commitWorldOption(project.id, worldOptions[0]!.id);

    const termManager = new TermbaseManager(repos, provider);
    const termOptions = await termManager.generateTermOptions(project.id, selectedBible.premise);
    const dantian = termManager.commitTermOption(project.id, termOptions.find((opt) => opt.payload.concept_id === "dantian")!.id);
    expect(dantian.english_translation).toBe("Dantian");

    const arcPlanner = new ArcPlanner(repos, provider);
    const arcOptions = await arcPlanner.generateArcOptions(project.id, 2);
    const arc = arcPlanner.commitArcOption(project.id, arcOptions[0]!.id);
    expect(arc.title).toContain("Slag");

    const beatGenerator = new BeatGenerator(repos, provider);
    const planOptions = await beatGenerator.generateChapterPlanOptions(project.id, {
      startChapter: 1,
      chapterCount: 1,
      arcId: arc.id,
    });
    const chapter = beatGenerator.commitChapterPlanOption(project.id, planOptions[0]!.id);
    expect(chapter.beats.length).toBeGreaterThanOrEqual(1);

    const drafter = new ChapterDrafter(repos, provider);
    let streamedTokens = 0;
    const draft = await drafter.draftChapter({
      chapterId: chapter.id,
      callbacks: { onToken: () => { streamedTokens++; } },
    });
    expect(draft.prose.length).toBeGreaterThan(100);
    expect(streamedTokens).toBeGreaterThan(10);

    const l1 = new DeterministicAuditor(repos);
    l1.persistForDraft(draft.id);
    const approval = new ApprovalService(repos);
    const approved = approval.approveDraft(draft.id, draft.id, []);
    expect(approved.is_approved).toBe(true);
    const settlement = new SettlementService(repos, provider);
    await settlement.analyze(chapter.id, draft.id);
    settlement.commitManualSummary(chapter.id, { actual_summary: draft.prose.slice(0, 180), actual_hook: chapter.cliffhanger_hook });

    const mdExporter = new MarkdownExporter(repos);
    expect(mdExporter.exportFullNovelMarkdown(project.id)).toContain("Chapter 1");
    const txtExporter = new TxtExporter(repos);
    expect(txtExporter.exportFullNovelTxt(project.id)).toContain("CHAPTER 1");
    const epubExporter = new EpubExporter(repos);
    expect(epubExporter.exportCleanHtml(project.id)).toContain("<!DOCTYPE html>");
    db.close();
  });
});
