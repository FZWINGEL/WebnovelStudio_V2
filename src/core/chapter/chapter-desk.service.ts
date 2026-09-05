import type { Repositories } from "../../db/repositories/index.js";
import type { CompletionOptions, ModelProvider } from "../providers/types.js";
import { BeatGenerator } from "../outline/beat.generator.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";
import { ChapterDrafter } from "../draft/chapter.drafter.js";
import { DeterministicAuditor } from "../audit/deterministic.auditor.js";
import { ApprovalService } from "../audit/approval.service.js";
import { SettlementService } from "../sync/settlement.service.js";
import { ContinuationService } from "../story/continuation.service.js";
import { WorkflowStateService, primaryWorkflowPill, primaryDeskAction } from "./workflow-state.service.js";
import { config } from "../../config/index.js";
import { WorkflowConflictError } from "../../db/errors.js";
import { publicReceipt } from "../context/context.receipt.js";
import { OptionService } from "../option/option.service.js";
import { classifySpineThreads } from "./spine-threads.js";
import { RepairService } from "../audit/repair.service.js";

export class ChapterDeskService {
  private beats: BeatGenerator;
  private commit: AuthoritativeCommitService;
  private drafter: ChapterDrafter;
  private l1: DeterministicAuditor;
  private approval: ApprovalService;
  private settlement: SettlementService;
  private continuation: ContinuationService;
  private workflow: WorkflowStateService;
  private options: OptionService;
  private repair: RepairService;

  constructor(
    private repos: Repositories,
    provider: ModelProvider,
  ) {
    this.beats = new BeatGenerator(repos, provider);
    this.commit = new AuthoritativeCommitService(repos);
    this.drafter = new ChapterDrafter(repos, provider);
    this.l1 = new DeterministicAuditor(repos);
    this.approval = new ApprovalService(repos);
    this.settlement = new SettlementService(repos, provider);
    this.continuation = new ContinuationService(repos, provider);
    this.workflow = new WorkflowStateService(repos);
    this.options = new OptionService(repos);
    this.repair = new RepairService(repos, provider);
  }

  snapshot(chapterId: string) {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
    const state = this.workflow.getState(chapterId);
    const drafts = this.repos.drafts.listDraftsForChapter(chapterId);
    const latestDraft = drafts[0] ?? null;
    const latestRun = this.repos.runs.latestForReference(chapterId);
    const receipt = latestRun?.context_receipt_id
      ? this.repos.runs.getReceipt(latestRun.context_receipt_id)
      : null;
    const working = this.repos.drafts.getWorkingProse(chapterId);
    const l1 = latestDraft ? this.repos.audits.latestL1(latestDraft.id) : null;
    const l2 = latestDraft ? this.repos.audits.latestL2(latestDraft.id) : null;
    const findings = (l1 ? this.repos.audits.listFindings(l1.id) : []).map((finding) => ({
      ...finding,
      waivers: this.repos.audits.listWaivers(finding.id),
    }));
    const l2Findings = (l2 ? this.repos.audits.listFindings(l2.id) : []).map((finding) => ({
      ...finding,
      waivers: this.repos.audits.listWaivers(finding.id),
    }));
    const threads = this.repos.plot.listThreads(chapter.project_id);
    return {
      chapter,
      chapters: this.repos.chapters.listChapters(chapter.project_id),
      state,
      pill: primaryWorkflowPill(state),
      primaryAction: primaryDeskAction(state),
      dbPath: config.dbPath,
      workingProse: working,
      latestDraft,
      latestRun,
      receipt: receipt ? publicReceipt(receipt) : null,
      l1,
      l2,
      l2Status: l2?.status ?? "not_run",
      findings,
      l2Findings,
      repairOffered: latestDraft ? this.repair.repairOfferedFor(latestDraft.id) : false,
      segments: latestDraft ? this.repos.segments.listForDraft(latestDraft.id) : [],
      canon: this.repos.canon.listEntities(chapter.project_id),
      threads,
      spineThreads: classifySpineThreads(threads, chapter.chapter_number),
      proposals: this.repos.settlements.listForChapter(chapterId),
      planOptions: this.repos.options.listOptions(chapter.project_id, "beats", chapterId, "latest"),
      planRuns: this.options.previousRuns(chapter.project_id, "beats", chapterId),
    };
  }

  async generatePlan(projectId: string, chapterNumber: number) {
    return this.beats.generateChapterPlanOptions(projectId, {
      startChapter: chapterNumber,
      chapterCount: 1,
    });
  }

  async generateBeatAlternatives(chapterId: string, opts?: { provider?: ModelProvider } & CompletionOptions) {
    const { provider, ...completion } = opts || {};
    const beats = provider ? new BeatGenerator(this.repos, provider) : this.beats;
    return beats.generateBeatAlternatives(chapterId, completion);
  }

  commitPlan(chapterId: string, optionId?: string) {
    return this.commit.commitChapterPlan(chapterId, optionId);
  }

  async write(
    chapterId: string,
    opts?: {
      signal?: AbortSignal;
      runId?: string;
      modelName?: string;
      provider?: ModelProvider;
    } & CompletionOptions,
  ) {
    const drafter = opts?.provider ? new ChapterDrafter(this.repos, opts.provider) : this.drafter;
    return drafter.draftChapter({
      chapterId,
      signal: opts?.signal,
      runId: opts?.runId,
      modelName: opts?.modelName ?? opts?.model,
      optionSelections: opts?.optionSelections,
      reasoningEffort: opts?.reasoningEffort,
    });
  }

  runL1(draftId: string) {
    return this.l1.persistForDraft(draftId);
  }

  approve(draftId: string) {
    return this.approval.approveDraft(draftId);
  }

  settleSummary(chapterId: string, payload: Record<string, unknown>) {
    return this.settlement.commitManualSummary(chapterId, payload);
  }

  continueFrom(chapterId: string) {
    return this.continuation.continueFrom(chapterId);
  }
}
