import { v4 as uuidv4 } from "uuid";
import type { Repositories } from "../../db/repositories/index.js";
import type { CompletionOptions, ModelMessage, ModelProvider } from "../providers/types.js";
import { ProviderError } from "../providers/types.js";
import { ContextCompiler } from "../context/context.compiler.js";
import { DraftRevisionService } from "./draft-revision.service.js";
import { RevisionEngine, type RevisePassageOptions } from "./revision.engine.js";
import { WorkflowConflictError } from "../../db/errors.js";
import type { DraftSegment } from "../models/segment.types.js";
import type { ChapterBeat, ChapterDraft } from "../models/index.js";

interface FrozenSegmentRequest {
  draftId: string;
  segmentId: string;
  instruction?: string;
  selectedText: string;
  surroundingContext?: string;
  messages: ModelMessage[];
  options: Record<string, unknown>;
  baseSegments: DraftSegment[];
}

export class SegmentService {
  private revisions: DraftRevisionService;
  private engine: RevisionEngine;
  private compiler: ContextCompiler;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider,
  ) {
    this.revisions = new DraftRevisionService(repos);
    this.engine = new RevisionEngine(provider);
    this.compiler = new ContextCompiler(repos);
  }

  ensureSegments(draftId: string, sourceRunId?: string | null): DraftSegment[] {
    const existing = this.repos.segments.listForDraft(draftId);
    if (existing.length) return existing;
    const draft = this.repos.drafts.getDraft(draftId) ?? this.repos.chapters.getDraft(draftId);
    if (!draft) throw new WorkflowConflictError("DRAFT_NOT_FOUND", `Draft ${draftId} not found`);
    const chapter = this.repos.chapters.getChapter(draft.chapter_id);
    const beats = (chapter?.beats || []) as ChapterBeat[];
    const chunks = splitProse(draft.prose, Math.max(beats.length, 1));
    return this.repos.segments.saveSegments(
      draftId,
      chunks.map((prose, index) => ({
        draft_id: draftId,
        beat_id: beats[index]?.id || `beat-${index + 1}`,
        sequence: index + 1,
        prose,
        source_run_id: sourceRunId ?? draft.run_id ?? null,
        parent_segment_id: null,
      })),
    );
  }

  async replaceSegment(draftId: string, segmentId: string, opts?: {
    instruction?: string;
    runId?: string;
    provider?: ModelProvider;
  } & CompletionOptions): Promise<{
    draft: ChapterDraft;
    segments: DraftSegment[];
  }> {
    const parent = this.repos.drafts.getDraft(draftId) ?? this.repos.chapters.getDraft(draftId);
    if (!parent) throw new WorkflowConflictError("DRAFT_NOT_FOUND", `Draft ${draftId} not found`);
    const currentSegments = this.ensureSegments(draftId);
    const currentSelected = currentSegments.find((s) => s.id === segmentId);
    if (!currentSelected) throw new WorkflowConflictError("SEGMENT_NOT_FOUND", `Segment ${segmentId} not found`);

    const { instruction, runId, provider, signal, ...requestedCompletion } = opts || {};
    const chapter = this.repos.chapters.getChapter(parent.chapter_id);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${parent.chapter_id} not found`);
    const activeProvider = provider || this.provider;
    const existing = runId ? this.repos.runs.getRun(runId) : null;
    const stored = existing ? this.readFrozenRequest(existing.frozen_request) : null;

    if (existing) {
      if (existing.project_id !== chapter.project_id || existing.reference_id !== chapter.id || existing.stage !== "segment_replacement") {
        throw new WorkflowConflictError("RUN_OWNERSHIP_MISMATCH", `Run ${existing.id} does not belong to segment replacement`);
      }
      if (stored && (stored.draftId !== draftId || stored.segmentId !== segmentId)) {
        throw new WorkflowConflictError("RUN_REQUEST_MISMATCH", `Run ${existing.id} is frozen for a different draft segment`);
      }
      const hasDraft = this.repos.drafts.listDraftsForChapter(parent.chapter_id).some((draft) => draft.run_id === existing.id);
      const pendingCancellation = existing.status === "cancelled" && Boolean(existing.cancel_requested_at) && !hasDraft;
      if (existing.status === "running" || (!pendingCancellation && existing.status !== "queued")) {
        throw new WorkflowConflictError("RUN_NOT_ACTIVE", `Run ${existing.id} is ${existing.status} and cannot be started`);
      }
      if (existing.status === "queued" && existing.cancel_requested_at) {
        throw new WorkflowConflictError("RUN_NOT_ACTIVE", `Run ${existing.id} has already been cancelled`);
      }
    }

    const baseSegments = stored?.baseSegments || currentSegments;
    const frozenSelected = baseSegments.find((segment) => segment.id === segmentId);
    if (!frozenSelected) throw new WorkflowConflictError("RUN_REQUEST_MISMATCH", `Frozen run does not contain segment ${segmentId}`);
    const selectedText = stored?.selectedText ?? frozenSelected.prose;
    const frozenInstruction = stored?.instruction ?? instruction;
    const completion = stored
      ? this.completionFromStored(stored.options, signal)
      : { ...requestedCompletion, signal };
    const providerOptions = this.providerOptions(completion);
    const revisionOptions: RevisePassageOptions = {
      selectedText,
      action: "expand_scene",
      customInstruction: frozenInstruction || `Rewrite only beat ${frozenSelected.beat_id}. Keep surrounding beats unchanged.`,
      surroundingContext: stored?.surroundingContext ?? (selectedText === parent.prose ? undefined : parent.prose.slice(0, 800)),
      completion,
    };
    const messages = stored?.messages || this.engine.buildMessages(revisionOptions);
    const frozenRequest: FrozenSegmentRequest = {
      draftId,
      segmentId,
      instruction: frozenInstruction,
      selectedText,
      surroundingContext: revisionOptions.surroundingContext,
      messages,
      options: providerOptions,
      baseSegments,
    };

    let receipt = existing?.context_receipt_id ? this.repos.runs.getReceipt(existing.context_receipt_id) : null;
    if (existing?.context_receipt_id && !receipt) {
      throw new WorkflowConflictError("RUN_MISSING_RECEIPT", `Run ${existing.id} references a missing receipt`);
    }
    let run = existing;
    if (!receipt) {
      receipt = this.compiler.freezeReceipt(chapter.id, providerOptions);
    }
    if (!run) {
      run = this.repos.runs.createRun({
        id: runId || uuidv4(),
        project_id: chapter.project_id,
        stage: "segment_replacement",
        reference_id: chapter.id,
        context_receipt_id: receipt.id,
        frozen_request: frozenRequest as unknown as Record<string, unknown>,
        provider: activeProvider.name,
        model: typeof completion.model === "string" ? completion.model : activeProvider.name,
        options: providerOptions,
        status: "running",
      });
    } else {
      // A caller-created queued run receives its immutable receipt and exact
      // request once, before the provider starts. A resumed run reuses both.
      if (!existing?.context_receipt_id || !stored) {
        run = this.repos.runs.updateRunDetails(run.id, {
          context_receipt_id: receipt.id,
          frozen_request: frozenRequest as unknown as Record<string, unknown>,
          provider: run.provider || activeProvider.name,
          model: typeof completion.model === "string" ? completion.model : run.model || activeProvider.name,
          options: providerOptions,
        });
      }
      if (!run) throw new WorkflowConflictError("RUN_CREATE_FAILED", "Could not establish segment replacement run");
      if (run.status === "queued" && !run.cancel_requested_at) {
        run = this.repos.runs.updateStatus(run.id, "running");
      }
    }
    if (!run || !receipt) throw new WorkflowConflictError("RUN_CREATE_FAILED", "Could not establish segment replacement run");

    let emitted = "";
    let generated = "";
    let failed: Error | null = null;
    const callbacks = {
      onToken: (token: string) => { emitted += token; },
    };
    if (run.cancel_requested_at || run.status === "cancelled" || signal?.aborted) {
      failed = new Error("Generation cancelled");
    } else {
      try {
        generated = await activeProvider.streamText(messages, callbacks, { ...completion, signal });
      } catch (error: unknown) {
        failed = error instanceof Error ? error : new Error(String(error));
        if (error instanceof ProviderError) emitted ||= error.failure.partialText || error.failure.stdout || "";
      }
    }

    // A successful provider return is authoritative even when it streamed a
    // short callback prefix first. On failure, preserve the emitted prefix.
    const replacement = failed
      ? emitted.trim()
      : generated.trim() || emitted.trim();
    const current = this.repos.runs.getRun(run.id);
    const cancelled = Boolean(current?.cancel_requested_at || current?.status === "cancelled" || signal?.aborted);
    const partial = cancelled || Boolean(failed) || !replacement.trim();
    const status = cancelled ? "cancelled" : failed ? "failed" : "completed";
    this.repos.runs.updateStatus(run.id, status, { error: failed?.message ?? null, completed: true });

    const nextSegments = baseSegments.map((segment) =>
      segment.id === frozenSelected.id
        ? {
            draft_id: "",
            beat_id: segment.beat_id,
            sequence: segment.sequence,
            prose: replacement || "(partial)",
            source_run_id: run.id,
            parent_segment_id: segment.id,
          }
        : {
            draft_id: "",
            beat_id: segment.beat_id,
            sequence: segment.sequence,
            prose: segment.prose,
            source_run_id: segment.source_run_id,
            parent_segment_id: segment.id,
          },
    );
    const assembled = nextSegments.map((s) => s.prose).join("\n\n");
    const child = this.revisions.saveRevision(parent.chapter_id, {
      prose: assembled,
      parentDraftId: parent.id,
      origin: "beat_replacement",
      runId: run.id,
      isPartial: partial,
      modelName: typeof completion.model === "string" ? completion.model : activeProvider.name,
    });
    const saved = this.repos.segments.saveSegments(
      child.id,
      nextSegments.map((segment) => ({ ...segment, draft_id: child.id })),
    );
    return { draft: child, segments: saved };
  }

  private providerOptions(completion: CompletionOptions): Record<string, unknown> {
    const { signal: _signal, ...stored } = completion;
    return stored;
  }

  private completionFromStored(stored: Record<string, unknown>, signal?: AbortSignal): CompletionOptions {
    return {
      model: typeof stored.model === "string" ? stored.model : undefined,
      temperature: typeof stored.temperature === "number" ? stored.temperature : 0.7,
      max_tokens: typeof stored.max_tokens === "number" ? stored.max_tokens : undefined,
      max_completion_tokens: typeof stored.max_completion_tokens === "number" ? stored.max_completion_tokens : undefined,
      top_p: typeof stored.top_p === "number" ? stored.top_p : undefined,
      stop: Array.isArray(stored.stop) ? stored.stop.filter((v): v is string => typeof v === "string") : undefined,
      response_format: stored.response_format && typeof stored.response_format === "object"
        ? stored.response_format as CompletionOptions["response_format"]
        : undefined,
      optionSelections: Array.isArray(stored.optionSelections)
        ? stored.optionSelections as CompletionOptions["optionSelections"]
        : undefined,
      reasoningEffort: typeof stored.reasoningEffort === "string" ? stored.reasoningEffort as CompletionOptions["reasoningEffort"] : undefined,
      thinkingBudget: typeof stored.thinkingBudget === "number" ? stored.thinkingBudget : undefined,
      signal,
    };
  }

  private readFrozenRequest(value: Record<string, unknown>): FrozenSegmentRequest | null {
    if (!value || typeof value !== "object") return null;
    const draftId = typeof value.draftId === "string" ? value.draftId : null;
    const segmentId = typeof value.segmentId === "string" ? value.segmentId : null;
    const selectedText = typeof value.selectedText === "string" ? value.selectedText : null;
    const messages = Array.isArray(value.messages)
      ? value.messages.filter((message): message is ModelMessage => (
          Boolean(message)
          && typeof message === "object"
          && ["system", "user", "assistant"].includes(String((message as { role?: unknown }).role))
          && typeof (message as { content?: unknown }).content === "string"
        ))
      : [];
    const options = value.options && typeof value.options === "object" && !Array.isArray(value.options)
      ? value.options as Record<string, unknown>
      : null;
    const baseSegments = Array.isArray(value.baseSegments)
      ? value.baseSegments.flatMap((segment): DraftSegment[] => {
          if (!segment || typeof segment !== "object") return [];
          const raw = segment as {
            id?: unknown;
            draft_id?: unknown;
            beat_id?: unknown;
            sequence?: unknown;
            prose?: unknown;
            source_run_id?: unknown;
            parent_segment_id?: unknown;
            created_at?: unknown;
          };
          if (
            typeof raw.id !== "string"
            || typeof raw.beat_id !== "string"
            || typeof raw.sequence !== "number"
            || typeof raw.prose !== "string"
          ) return [];
          return [{
            id: raw.id,
            draft_id: typeof raw.draft_id === "string" ? raw.draft_id : "",
            beat_id: raw.beat_id,
            sequence: raw.sequence,
            prose: raw.prose,
            source_run_id: typeof raw.source_run_id === "string" ? raw.source_run_id : null,
            parent_segment_id: typeof raw.parent_segment_id === "string" ? raw.parent_segment_id : null,
            created_at: typeof raw.created_at === "string" ? raw.created_at : "",
          }];
        })
      : [];
    if (!draftId || !segmentId || selectedText === null || messages.length === 0 || !options || baseSegments.length === 0) return null;
    return {
      draftId,
      segmentId,
      instruction: typeof value.instruction === "string" ? value.instruction : undefined,
      selectedText,
      surroundingContext: typeof value.surroundingContext === "string" ? value.surroundingContext : undefined,
      messages,
      options,
      baseSegments,
    };
  }
}

function splitProse(prose: string, parts: number): string[] {
  const paragraphs = prose.split(/\n\s*\n/).filter((p) => p.trim());
  if (paragraphs.length <= parts) {
    const chunks = [...paragraphs];
    while (chunks.length < parts) chunks.push("");
    return chunks.slice(0, parts);
  }
  const size = Math.ceil(paragraphs.length / parts);
  const chunks: string[] = [];
  for (let i = 0; i < parts; i++) {
    chunks.push(paragraphs.slice(i * size, i === parts - 1 ? undefined : (i + 1) * size).join("\n\n"));
  }
  return chunks;
}
