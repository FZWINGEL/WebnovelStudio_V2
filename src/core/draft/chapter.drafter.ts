import type { Repositories } from "../../db/repositories/index.js";
import type { CompletionOptions, ModelProvider, ModelMessage, StreamCallbacks } from "../providers/types.js";
import { ProviderError } from "../providers/types.js";
import { ContextCompiler, type CompiledContext } from "../context/context.compiler.js";
import { ChapterBeatSchema, type ChapterBeat, type ChapterDraft } from "../models/index.js";
import type { GenerationRun, ContextReceipt } from "../../db/repositories/draft.repo.js";
import { WorkflowConflictError } from "../../db/errors.js";
import { DraftRevisionService } from "./draft-revision.service.js";
import { SegmentService } from "./segment.service.js";

export interface DraftChapterOptions {
  chapterId: string;
  modelName?: string;
  temperature?: number;
  maxTokens?: number;
  maxCompletionTokens?: number;
  topP?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  top_p?: number;
  stop?: string[];
  callbacks?: StreamCallbacks;
  signal?: AbortSignal;
  runId?: string;
  optionSelections?: CompletionOptions["optionSelections"];
  reasoningEffort?: CompletionOptions["reasoningEffort"];
  thinkingBudget?: number;
}

interface PreparedGeneration {
  run: GenerationRun;
  receipt: ContextReceipt;
  messages: ModelMessage[];
  completion: CompletionOptions;
  mode: "chapter" | "beat_by_beat";
  beats: ChapterBeat[];
}

/** The drafter owns the immutable receipt and durable run boundary. */
export class ChapterDrafter {
  private compiler: ContextCompiler;
  private revisions: DraftRevisionService;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider,
  ) {
    this.compiler = new ContextCompiler(repos);
    this.revisions = new DraftRevisionService(repos);
  }

  getCompiledContext(chapterId: string): CompiledContext {
    return this.compiler.compileChapterContext(chapterId);
  }

  async draftChapter(opts: DraftChapterOptions): Promise<ChapterDraft> {
    const prepared = this.prepare(opts, "chapter");
    if (this.isCancelled(prepared.run, opts.signal)) {
      return this.finish(opts.chapterId, prepared, "", new Error("Generation cancelled"), opts.signal);
    }
    if (prepared.mode === "beat_by_beat") {
      throw new WorkflowConflictError("RUN_MODE_MISMATCH", "This run was created for beat-by-beat generation");
    }

    let emitted = "";
    let prose = "";
    let failed: Error | null = null;
    const callbacks = opts.callbacks
      ? this.accumulatingCallbacks(opts.callbacks, (token) => { emitted += token; })
      : undefined;

    try {
      prose = callbacks
        ? await this.provider.streamText(prepared.messages, callbacks, prepared.completion)
        : await this.provider.generateText(prepared.messages, prepared.completion);
    } catch (error: unknown) {
      failed = error instanceof Error ? error : new Error(String(error));
      if (error instanceof ProviderError) {
        emitted ||= error.failure.partialText || error.failure.stdout || "";
      }
    }

    // Callback output survives providers that throw a plain Error after
    // emitting a prefix. A complete provider response remains authoritative.
    if (failed && emitted) prose = emitted;
    else if (!prose && emitted) prose = emitted;
    return this.finish(opts.chapterId, prepared, prose, failed, opts.signal);
  }

  async draftBeatByBeat(
    chapterId: string,
    opts?: Omit<DraftChapterOptions, "chapterId">,
  ): Promise<ChapterDraft> {
    const options: DraftChapterOptions = { ...opts, chapterId };
    const prepared = this.prepare(options, "beat_by_beat");
    if (this.isCancelled(prepared.run, options.signal)) {
      return this.finish(chapterId, prepared, "", new Error("Generation cancelled"), options.signal);
    }

    const chapter = this.repos.chapters.getChapter(chapterId)!;
    if (prepared.mode !== "beat_by_beat") {
      throw new WorkflowConflictError("RUN_MODE_MISMATCH", "This run was created for full-chapter generation");
    }
    const frozenBeats = prepared.beats;
    if (frozenBeats.length === 0) {
      return this.finish(chapterId, prepared, "", new Error("Beat-by-beat generation requires at least one beat"), options.signal);
    }

    let accumulated = "";
    const segmentProse: string[] = [];
    let failed: Error | null = null;
    try {
      for (const beat of frozenBeats) {
        if (this.isCancelled(this.repos.runs.getRun(prepared.run.id), options.signal)) {
          failed = new Error("Generation cancelled");
          segmentProse.push("(partial)");
          break;
        }
        const beatPrompt = [
          prepared.receipt.user_message,
          `\n=== CURRENT BEAT ${beat.order} ===`,
          beat.instruction,
          `Expected characters: ${(beat.expected_characters || []).join(", ") || "none specified"}`,
          `Target words: ${beat.target_words}`,
          accumulated ? `\n=== PRECEDING GENERATED PROSE ===\n${accumulated}` : "",
          "Write only this beat. Continue directly from the preceding prose and do not repeat it.",
        ].filter(Boolean).join("\n");
        const messages: ModelMessage[] = [
          { role: "system", content: prepared.receipt.system_message },
          { role: "user", content: beatPrompt },
        ];
        const beatRun = this.repos.runs.createRun({
          project_id: chapter.project_id,
          stage: "draft_beat",
          reference_id: `${chapter.id}:beat:${beat.order}`,
          context_receipt_id: prepared.receipt.id,
          frozen_request: {
            parentRunId: prepared.run.id,
            chapterId,
            beat,
            messages,
            ...this.providerOptions(prepared.completion),
          },
          provider: this.provider.name,
          model: prepared.completion.model || this.provider.name,
          options: this.providerOptions(prepared.completion),
          status: "running",
        });
        let beatText = "";
        const beatCallbacks = options.callbacks
          ? this.accumulatingCallbacks({ ...options.callbacks, onComplete: undefined }, (token) => { beatText += token; })
          : undefined;
        try {
          const generated = beatCallbacks
            ? await this.provider.streamText(messages, beatCallbacks, prepared.completion)
            : await this.provider.generateText(messages, prepared.completion);
          // A complete provider return is authoritative over any callback
          // prefix. Keep the prefix only when the provider did not return text.
          beatText = generated || beatText;
        } catch (error: unknown) {
          failed = error instanceof Error ? error : new Error(String(error));
          if (error instanceof ProviderError) beatText ||= error.failure.partialText || error.failure.stdout || "";
        }
        if (beatText) {
          const trimmed = beatText.trim();
          segmentProse.push(trimmed);
          accumulated += `${accumulated ? "\n\n" : ""}${trimmed}`;
        } else if (failed) {
          segmentProse.push("(partial)");
        }
        const beatCancelled = this.isCancelled(this.repos.runs.getRun(prepared.run.id), options.signal);
        this.repos.runs.updateStatus(beatRun.id, beatCancelled ? "cancelled" : failed ? "failed" : "completed", {
          error: failed?.message ?? null,
          completed: true,
        });
        if (failed) break;
      }
    } catch (error: unknown) {
      failed = error instanceof Error ? error : new Error(String(error));
    }

    while (segmentProse.length < frozenBeats.length) segmentProse.push("");
    options.callbacks?.onComplete?.(accumulated);
    return this.finish(chapterId, prepared, accumulated, failed, options.signal, segmentProse);
  }

  private prepare(opts: DraftChapterOptions, mode: "chapter" | "beat_by_beat"): PreparedGeneration {
    const chapter = this.repos.chapters.getChapter(opts.chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${opts.chapterId} not found`);

    const requestedCompletion = this.completionFromOptions(opts);
    const existing = opts.runId ? this.repos.runs.getRun(opts.runId) : null;
    if (existing) {
      if (existing.project_id !== chapter.project_id || existing.reference_id !== chapter.id || existing.stage !== "draft") {
        throw new WorkflowConflictError("RUN_OWNERSHIP_MISMATCH", `Run ${existing.id} does not belong to chapter ${chapter.id}`);
      }
      const hasDraft = this.repos.drafts.listDraftsForChapter(chapter.id).some((draft) => draft.run_id === existing.id);
      const pendingCancellation = existing.status === "cancelled" && Boolean(existing.cancel_requested_at) && !hasDraft;
      if (existing.status === "running" || (!pendingCancellation && existing.status !== "queued")) {
        throw new WorkflowConflictError("RUN_NOT_ACTIVE", `Run ${existing.id} is ${existing.status} and cannot be started`);
      }
      if (existing.status === "queued" && existing.cancel_requested_at) {
        throw new WorkflowConflictError("RUN_NOT_ACTIVE", `Run ${existing.id} has already been cancelled`);
      }
      const storedMode = existing.frozen_request.mode === "beat_by_beat" ? "beat_by_beat" : "chapter";
      if (storedMode !== mode) {
        throw new WorkflowConflictError("RUN_MODE_MISMATCH", `Run ${existing.id} was created for ${storedMode} generation`);
      }
      const receipt = existing.context_receipt_id ? this.repos.runs.getReceipt(existing.context_receipt_id) : null;
      if (existing.context_receipt_id && !receipt) {
        throw new WorkflowConflictError("RUN_MISSING_RECEIPT", `Run ${existing.id} references a missing receipt`);
      }
      const frozen = Object.keys(existing.frozen_request).length
        ? existing.frozen_request
        : (receipt?.provider_options || {});
      const completion = this.completionFromStored(frozen, receipt, opts.signal);
      if (receipt) {
        if (existing.status === "queued" && !existing.cancel_requested_at) this.repos.runs.updateStatus(existing.id, "running");
        return {
          run: this.repos.runs.getRun(existing.id)!,
          receipt,
          messages: [
            { role: "system", content: receipt.system_message },
            { role: "user", content: receipt.user_message },
          ],
          completion,
          mode: storedMode,
          beats: this.frozenBeats(existing.frozen_request, chapter.beats),
        };
      }

      const receiptCreated = this.compiler.freezeReceipt(opts.chapterId, this.providerOptions(completion));
      const run = this.repos.runs.updateRunDetails(existing.id, {
        context_receipt_id: receiptCreated.id,
        frozen_request: this.frozenRequest(opts.chapterId, mode, completion, chapter.beats),
        provider: existing.provider || this.provider.name,
        model: completion.model || opts.modelName || this.provider.name,
        options: this.providerOptions(completion),
      })!;
      if (run.status === "queued" && !run.cancel_requested_at) this.repos.runs.updateStatus(run.id, "running");
      return {
        run: this.repos.runs.getRun(run.id)!,
        receipt: receiptCreated,
        messages: [
          { role: "system", content: receiptCreated.system_message },
          { role: "user", content: receiptCreated.user_message },
        ],
        completion,
        mode,
        beats: chapter.beats,
      };
    }

    const receipt = this.compiler.freezeReceipt(opts.chapterId, this.providerOptions(requestedCompletion));
    const run = this.repos.runs.createRun({
      id: opts.runId,
      project_id: chapter.project_id,
      stage: "draft",
      reference_id: chapter.id,
      context_receipt_id: receipt.id,
      frozen_request: this.frozenRequest(chapter.id, mode, requestedCompletion, chapter.beats),
      provider: this.provider.name,
      model: requestedCompletion.model || opts.modelName || this.provider.name,
      options: this.providerOptions(requestedCompletion),
      status: "running",
    });
    return {
      run,
      receipt,
      messages: [
        { role: "system", content: receipt.system_message },
        { role: "user", content: receipt.user_message },
      ],
      completion: requestedCompletion,
      mode,
      beats: chapter.beats,
    };
  }

  private completionFromOptions(opts: DraftChapterOptions): CompletionOptions {
    return {
      model: opts.modelName,
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxTokens ?? opts.max_tokens ?? 4096,
      ...((opts.maxCompletionTokens ?? opts.max_completion_tokens) === undefined ? {} : { max_completion_tokens: opts.maxCompletionTokens ?? opts.max_completion_tokens }),
      ...((opts.topP ?? opts.top_p) === undefined ? {} : { top_p: opts.topP ?? opts.top_p }),
      ...(opts.stop === undefined ? {} : { stop: opts.stop }),
      optionSelections: opts.optionSelections,
      reasoningEffort: opts.reasoningEffort,
      thinkingBudget: opts.thinkingBudget,
      signal: opts.signal,
    };
  }

  private completionFromStored(
    stored: Record<string, unknown>,
    receipt: ContextReceipt | null,
    signal?: AbortSignal,
  ): CompletionOptions {
    const source = Object.keys(stored).length ? stored : (receipt?.provider_options || {});
    return {
      model: typeof source.model === "string" ? source.model : undefined,
      temperature: typeof source.temperature === "number" ? source.temperature : 0.7,
      max_tokens: typeof source.max_tokens === "number" ? source.max_tokens : 4096,
      max_completion_tokens: typeof source.max_completion_tokens === "number" ? source.max_completion_tokens : undefined,
      top_p: typeof source.top_p === "number" ? source.top_p : undefined,
      stop: Array.isArray(source.stop) ? source.stop.filter((v): v is string => typeof v === "string") : undefined,
      optionSelections: Array.isArray(source.optionSelections) ? source.optionSelections as CompletionOptions["optionSelections"] : undefined,
      reasoningEffort: typeof source.reasoningEffort === "string" ? source.reasoningEffort as CompletionOptions["reasoningEffort"] : undefined,
      thinkingBudget: typeof source.thinkingBudget === "number" ? source.thinkingBudget : undefined,
      signal,
    };
  }

  private providerOptions(completion: CompletionOptions): Record<string, unknown> {
    const { signal: _signal, ...stored } = completion;
    return stored;
  }

  private frozenRequest(chapterId: string, mode: string, completion: CompletionOptions, beats: ChapterBeat[]): Record<string, unknown> {
    return { chapterId, mode, beats, ...this.providerOptions(completion) };
  }

  private frozenBeats(stored: Record<string, unknown>, fallback: ChapterBeat[]): ChapterBeat[] {
    if (!Array.isArray(stored.beats)) return fallback;
    return stored.beats.flatMap((beat) => {
      const parsed = ChapterBeatSchema.safeParse(beat);
      return parsed.success ? [parsed.data] : [];
    });
  }

  private accumulatingCallbacks(callbacks: StreamCallbacks, append: (token: string) => void): StreamCallbacks {
    return {
      onToken: (token) => {
        append(token);
        callbacks.onToken?.(token);
      },
      onThinkingToken: callbacks.onThinkingToken,
      onError: callbacks.onError,
      onComplete: callbacks.onComplete,
    };
  }

  private isCancelled(run: GenerationRun | null, signal?: AbortSignal): boolean {
    return Boolean(run?.cancel_requested_at || run?.status === "cancelled" || signal?.aborted);
  }

  private finish(
    chapterId: string,
    prepared: PreparedGeneration,
    prose: string,
    failed: Error | null,
    signal?: AbortSignal,
    segmentProse?: string[],
  ): ChapterDraft {
    const cancelled = this.isCancelled(this.repos.runs.getRun(prepared.run.id), signal);
    const isPartial = cancelled || Boolean(failed) || !prose.trim();
    const status = cancelled ? "cancelled" : failed ? "failed" : "completed";
    this.repos.runs.updateStatus(prepared.run.id, status, {
      error: failed?.message ?? null,
      completed: true,
    });
    const draft = this.revisions.saveRevision(chapterId, {
      prose: prose || "(partial)",
      origin: "generated",
      runId: prepared.run.id,
      isPartial,
      modelName: prepared.completion.model || this.provider.name,
    });
    if (segmentProse && segmentProse.length > 0) {
      this.repos.segments.saveSegments(
        draft.id,
        segmentProse.map((segment, index) => ({
          draft_id: draft.id,
          beat_id: prepared.beats[index]?.id || `beat-${index + 1}`,
          sequence: index + 1,
          prose: segment,
          source_run_id: prepared.run.id,
          parent_segment_id: null,
        })),
      );
    } else {
      new SegmentService(this.repos, this.provider).ensureSegments(draft.id, prepared.run.id);
    }
    this.repos.chapters.updateChapter(chapterId, { status: "drafting" });
    return draft;
  }
}
