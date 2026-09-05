import type { Repositories } from "../../db/repositories/index.js";
import type { AuthoritativeRevision, RevisionTargetType, WorkingPlan } from "../models/revision.types.js";
import {
  CanonEntityCandidateSchema,
  PlotThreadSchema,
  StoryArcCandidateSchema,
  TermbaseCandidateSchema,
  WorkingPlanSchema,
  type CanonEntity,
  type GenerationOption,
  type PlotThread,
  type TermbaseEntry,
} from "../models/index.js";
import { SettlementSummaryPayloadSchema } from "../models/settlement.types.js";
import { WorkflowConflictError } from "../../db/errors.js";

export class AuthoritativeCommitService {
  constructor(private repos: Repositories) {}

  commitOption(optionId: string): { revision: AuthoritativeRevision; option: GenerationOption } {
    return this.repos.revisions.withTransaction(() => {
      const option = this.repos.options.getOption(optionId);
      if (!option) throw new WorkflowConflictError("OPTION_NOT_FOUND", `Option ${optionId} not found`);
      this.repos.options.selectOption(optionId);

      let revision: AuthoritativeRevision;
      switch (option.stage) {
        case "character":
        case "world_rule":
          revision = this.commitCanonPayload(option.project_id, option.payload, option.id);
          break;
        case "outline":
          revision = this.commitArcPayload(option.project_id, option.payload, option.id);
          break;
        case "beats":
          revision = this.commitChapterPlanFromOption(option);
          break;
        case "term":
          revision = this.commitTermPayload(option.project_id, option.payload, option.id);
          break;
        case "plot_thread":
          revision = this.createThread(option.project_id, option.payload).revision;
          break;
        default:
          throw new WorkflowConflictError("UNSUPPORTED_STAGE", `Cannot commit stage ${option.stage}`);
      }
      const committed = this.repos.options.markCommitted(optionId);
      if (!committed) throw new WorkflowConflictError("OPTION_NOT_FOUND", `Option ${optionId} not found`);
      return { option: committed, revision };
    });
  }

  /**
   * Commit the editable working plan while retaining candidate provenance.
   * `sourceOptionId` lets callers commit hand-edited working data without
   * replacing it with the original option payload. `optionId` remains the
   * legacy shorthand used by the current route.
   */
  commitChapterPlan(chapterId: string, optionId?: string, sourceOptionId?: string): AuthoritativeRevision {
    return this.repos.revisions.withTransaction(() => this.commitChapterPlanInTransaction(chapterId, optionId, sourceOptionId));
  }

  private commitChapterPlanInTransaction(chapterId: string, optionId?: string, sourceOptionId?: string): AuthoritativeRevision {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);

    let plan: Record<string, unknown>;
    const working = (chapter.working_plan_json as Record<string, unknown> | null) || null;
    const workingSourceOptionId = typeof working?.sourceOptionId === "string"
      ? working.sourceOptionId
      : typeof working?.source_option_id === "string" ? working.source_option_id : undefined;
    const selectedOptionId = optionId || sourceOptionId || workingSourceOptionId;
    let selectedOption: GenerationOption | null = null;
    if (selectedOptionId) {
      const option = this.repos.options.getOption(selectedOptionId);
      if (!option || option.reference_id !== chapterId) {
        throw new WorkflowConflictError("OPTION_NOT_FOUND", "Plan option does not belong to this chapter");
      }
      if (option.stage !== "beats" || option.project_id !== chapter.project_id) {
        throw new WorkflowConflictError("OPTION_NOT_FOUND", "Plan option does not belong to this chapter");
      }
      this.repos.options.selectOption(selectedOptionId);
      selectedOption = option;
      // A matching working copy contains the author's edits and must win over
      // the immutable generated candidate. If it has not been saved yet, use
      // the option payload and attach both provenance spellings for the next
      // save/commit cycle.
      plan = working && workingSourceOptionId === option.id
        ? working
        : { ...option.payload, sourceOptionId: option.id, source_option_id: option.id };
    } else {
      plan = working || {};
      if (!plan.title && !plan.beats) {
        throw new WorkflowConflictError("EMPTY_WORKING_PLAN", "Working plan is empty");
      }
    }

    try {
      plan = WorkingPlanSchema.parse(plan);
    } catch (error) {
      throw new WorkflowConflictError("INVALID_PLAN", error instanceof Error ? error.message : "Invalid chapter plan");
    }

    if (plan.sourceOptionId && plan.source_option_id && plan.sourceOptionId !== plan.source_option_id) {
      throw new WorkflowConflictError("INVALID_PLAN", "Working plan source option identifiers must match");
    }
    const normalizedSourceOptionId = typeof plan.sourceOptionId === "string"
      ? plan.sourceOptionId
      : typeof plan.source_option_id === "string" ? plan.source_option_id : selectedOption?.id ?? null;
    if (normalizedSourceOptionId) {
      plan = {
        ...plan,
        sourceOptionId: normalizedSourceOptionId,
        source_option_id: normalizedSourceOptionId,
      };
    }
    const parentId = chapter.active_plan_revision_id ?? null;
    const revision = this.repos.revisions.append({
      project_id: chapter.project_id,
      target_type: "chapter_plan",
      target_id: chapterId,
      parent_revision_id: parentId,
      source_option_id: normalizedSourceOptionId,
      payload: plan,
    });
    this.repos.chapters.setActivePlanRevision(chapterId, revision.id);
    this.repos.chapters.applyPlanProjection(chapterId, plan);
    // Store the normalized working copy as part of commit. This keeps the
    // selected source and any hand edits visible after a page reload.
    this.repos.chapters.saveWorkingPlan(chapterId, plan);
    if (parentId && JSON.stringify(this.repos.revisions.getRevision(parentId)?.payload ?? {}) !== JSON.stringify(plan)) {
      this.markDirtyFrom(chapter.project_id, chapter.chapter_number + 1);
    }
    if (selectedOption) {
      const committed = this.repos.options.markCommitted(selectedOption.id);
      if (!committed) throw new WorkflowConflictError("OPTION_NOT_FOUND", `Option ${optionId} not found`);
    }
    return revision;
  }

  editCanon(entityId: string, updates: Record<string, unknown>): { entity: CanonEntity; revision: AuthoritativeRevision } {
    return this.repos.revisions.withTransaction(() => {
      const existing = this.repos.canon.getEntity(entityId);
      if (!existing || existing.retired_at) {
        throw new WorkflowConflictError("ENTITY_NOT_FOUND", `Canon entity ${entityId} not found`);
      }
      const merged = { ...existing, ...updates } as CanonEntity;
      const validated = this.validateRevisionPayload("canon_entity", merged as unknown as Record<string, unknown>);
      const updated = this.repos.canon.updateEntity(entityId, updates)!;
      const revision = this.appendFor("canon_entity", existing.project_id, entityId, existing.active_revision_id, validated);
      this.repos.revisions.setActivePointer("canon_entities", entityId, revision.id);
      return { entity: updated, revision };
    });
  }

  editTerm(termId: string, updates: Record<string, unknown>): { term: TermbaseEntry; revision: AuthoritativeRevision } {
    return this.repos.revisions.withTransaction(() => {
      const existing = this.repos.termbase.getTerm(termId);
      if (!existing || existing.retired_at) {
        throw new WorkflowConflictError("TERM_NOT_FOUND", `Term ${termId} not found`);
      }
      const merged = { ...existing, ...updates };
      const validated = this.validateRevisionPayload("term", merged);
      const updated = this.repos.termbase.updateTerm(termId, updates)!;
      const revision = this.appendFor("term", existing.project_id, termId, existing.active_revision_id, validated);
      this.repos.revisions.setActivePointer("termbase", termId, revision.id);
      return { term: updated, revision };
    });
  }

  editThread(threadId: string, updates: Record<string, unknown>): { thread: PlotThread; revision: AuthoritativeRevision } {
    return this.repos.revisions.withTransaction(() => {
      const existing = this.repos.plot.getThread(threadId);
      if (!existing || existing.retired_at) {
        throw new WorkflowConflictError("THREAD_NOT_FOUND", `Plot thread ${threadId} not found`);
      }
      const merged = { ...existing, ...updates };
      const validated = this.validateRevisionPayload("plot_thread", merged);
      const updated = this.repos.plot.updateThread(threadId, updates)!;
      const revision = this.appendFor("plot_thread", existing.project_id, threadId, existing.active_revision_id, validated);
      this.repos.revisions.setActivePointer("plot_threads", threadId, revision.id);
      return { thread: updated, revision };
    });
  }

  createThread(projectId: string, payload: Record<string, unknown>): { thread: PlotThread; revision: AuthoritativeRevision } {
    return this.repos.revisions.withTransaction(() => {
      const validated = this.validateRevisionPayload("plot_thread", payload);
      const thread = this.repos.plot.createThread({
        ...(validated as object),
        project_id: projectId,
      } as Parameters<Repositories["plot"]["createThread"]>[0]);
      const revision = this.appendFor("plot_thread", projectId, thread.id, null, thread as unknown as Record<string, unknown>);
      this.repos.revisions.setActivePointer("plot_threads", thread.id, revision.id);
      return { thread, revision };
    });
  }

  retireCanon(entityId: string): AuthoritativeRevision[] {
    return this.repos.revisions.withTransaction(() => {
      const existing = this.repos.canon.getEntity(entityId);
      if (!existing) throw new WorkflowConflictError("ENTITY_NOT_FOUND", `Canon entity ${entityId} not found`);
      const history = this.repos.revisions.listForTarget("canon_entity", entityId);
      this.repos.canon.retireEntity(entityId);
      return history;
    });
  }

  retireTerm(termId: string): AuthoritativeRevision[] {
    return this.repos.revisions.withTransaction(() => {
      const existing = this.repos.termbase.getTerm(termId);
      if (!existing) throw new WorkflowConflictError("TERM_NOT_FOUND", `Term ${termId} not found`);
      const history = this.repos.revisions.listForTarget("term", termId);
      this.repos.termbase.retireTerm(termId);
      return history;
    });
  }

  retireThread(threadId: string): AuthoritativeRevision[] {
    return this.repos.revisions.withTransaction(() => {
      const existing = this.repos.plot.getThread(threadId);
      if (!existing) throw new WorkflowConflictError("THREAD_NOT_FOUND", `Plot thread ${threadId} not found`);
      const history = this.repos.revisions.listForTarget("plot_thread", threadId);
      this.repos.plot.retireThread(threadId);
      return history;
    });
  }

  commitCanonPayload(projectId: string, payload: Record<string, unknown>, sourceOptionId?: string | null): AuthoritativeRevision {
    return this.repos.revisions.withTransaction(() => {
      const validated = this.validateRevisionPayload("canon_entity", payload);
      const name = String(validated.name || "");
      const existing = name ? this.repos.canon.getEntityByName(projectId, name) : null;
      const entity = existing
        ? this.repos.canon.updateEntity(existing.id, validated)!
        : this.repos.canon.createEntity({ ...validated, project_id: projectId } as Parameters<Repositories["canon"]["createEntity"]>[0]);
      const revision = this.appendFor("canon_entity", projectId, entity.id, existing?.active_revision_id, validated, sourceOptionId);
      this.repos.revisions.setActivePointer("canon_entities", entity.id, revision.id);
      return revision;
    });
  }

  commitArcPayload(projectId: string, payload: Record<string, unknown>, sourceOptionId?: string | null): AuthoritativeRevision {
    return this.repos.revisions.withTransaction(() => {
      const validated = this.validateRevisionPayload("story_arc", payload);
      const arcNumber = Number(validated.arc_number);
      const existing = Number.isFinite(arcNumber) ? this.repos.plot.getArcByNumber(projectId, arcNumber) : null;
      const arc = existing
        ? this.repos.plot.updateArc(existing.id, validated)!
        : this.repos.plot.createArc({ ...validated, project_id: projectId } as Parameters<Repositories["plot"]["createArc"]>[0]);
      const revision = this.appendFor("story_arc", projectId, arc.id, existing?.active_revision_id, validated, sourceOptionId);
      this.repos.revisions.setActivePointer("story_arcs", arc.id, revision.id);
      return revision;
    });
  }

  commitTermPayload(projectId: string, payload: Record<string, unknown>, sourceOptionId?: string | null): AuthoritativeRevision {
    return this.repos.revisions.withTransaction(() => {
      const validated = this.validateRevisionPayload("term", payload);
      const conceptId = String(validated.concept_id || "");
      const existing = conceptId ? this.repos.termbase.getTermByConcept(projectId, conceptId) : null;
      const term = existing
        ? this.repos.termbase.updateTerm(existing.id, validated)!
        : this.repos.termbase.createTerm({ ...validated, project_id: projectId } as Parameters<Repositories["termbase"]["createTerm"]>[0]);
      const revision = this.appendFor("term", projectId, term.id, existing?.active_revision_id, validated, sourceOptionId);
      this.repos.revisions.setActivePointer("termbase", term.id, revision.id);
      return revision;
    });
  }

  commitSummary(chapterId: string, payload: Record<string, unknown>, sourceProposalId?: string | null): AuthoritativeRevision {
    return this.repos.revisions.withTransaction(() => {
      const chapter = this.repos.chapters.getChapter(chapterId);
      if (!chapter) throw new WorkflowConflictError("CHAPTER_NOT_FOUND", `Chapter ${chapterId} not found`);
      const approved = chapter.approved_draft_id ? this.repos.chapters.getDraft(chapter.approved_draft_id) : null;
      if (!approved || !approved.is_approved || approved.is_partial) {
        throw new WorkflowConflictError("APPROVED_DRAFT_REQUIRED", "An approved, complete draft is required for settlement");
      }
      const sourceDraftId = String(payload.source_draft_id || approved.id);
      if (sourceDraftId !== approved.id) {
        throw new WorkflowConflictError("STALE_SETTLEMENT", "Summary is bound to a different approved draft");
      }
      let summaryPayload: Record<string, unknown>;
      try {
        summaryPayload = SettlementSummaryPayloadSchema.parse({
          ...payload,
          source_draft_id: approved.id,
          actual_hook: payload.actual_hook == null ? null : payload.actual_hook,
        });
      } catch (error) {
        throw new WorkflowConflictError("INVALID_SUMMARY", error instanceof Error ? error.message : "Actual summary is required");
      }
      const previous = chapter.accepted_summary_revision_id
        ? this.repos.revisions.getRevision(chapter.accepted_summary_revision_id)
        : null;
      const parentId = this.repos.revisions.listForTarget("chapter_summary", chapterId).at(-1)?.id ?? null;
      const revision = this.repos.revisions.append({
        project_id: chapter.project_id,
        target_type: "chapter_summary",
        target_id: chapterId,
        parent_revision_id: parentId,
        source_proposal_id: sourceProposalId ?? null,
        payload: summaryPayload,
      });
      this.repos.chapters.setAcceptedSummaryRevision(chapterId, revision.id);
      if (previous && JSON.stringify(previous.payload) !== JSON.stringify(summaryPayload)) {
        this.markDirtyFrom(chapter.project_id, chapter.chapter_number + 1);
      }
      return revision;
    });
  }

  private commitChapterPlanFromOption(option: GenerationOption): AuthoritativeRevision {
    const chapterId = option.reference_id;
    if (!chapterId) throw new WorkflowConflictError("MISSING_CHAPTER", "Beat option is missing chapter reference");
    return this.commitChapterPlan(chapterId, option.id);
  }

  private appendFor(
    targetType: RevisionTargetType,
    projectId: string,
    targetId: string,
    parentId: string | null | undefined,
    payload: Record<string, unknown>,
    sourceOptionId?: string | null,
  ): AuthoritativeRevision {
    const validated = this.validateRevisionPayload(targetType, payload);
    return this.repos.revisions.append({
      project_id: projectId,
      target_type: targetType,
      target_id: targetId,
      parent_revision_id: parentId ?? null,
      source_option_id: sourceOptionId ?? null,
      payload: validated,
    });
  }

  private validateRevisionPayload(targetType: RevisionTargetType, payload: Record<string, unknown>): Record<string, unknown> {
    try {
      switch (targetType) {
        case "story_arc": return StoryArcCandidateSchema.parse(payload) as Record<string, unknown>;
        case "canon_entity": return CanonEntityCandidateSchema.parse(payload) as Record<string, unknown>;
        case "term": return TermbaseCandidateSchema.parse(payload) as Record<string, unknown>;
        case "plot_thread": return PlotThreadSchema.omit({ id: true, project_id: true, created_at: true, updated_at: true, active_revision_id: true, retired_at: true }).parse(payload) as Record<string, unknown>;
        case "chapter_plan": return WorkingPlanSchema.parse(payload) as Record<string, unknown>;
        case "chapter_summary": return SettlementSummaryPayloadSchema.parse(payload) as Record<string, unknown>;
      }
    } catch (error) {
      throw new WorkflowConflictError("INVALID_REVISION_PAYLOAD", error instanceof Error ? error.message : "Invalid authoritative payload");
    }
  }

  private markDirtyFrom(projectId: string, chapterNumber: number): void {
    const project = this.repos.projects.getProject(projectId);
    const current = project?.continuity_dirty_from_chapter ?? null;
    this.repos.projects.setContinuityDirtyFrom(projectId, current == null ? chapterNumber : Math.min(current, chapterNumber));
  }
}

export type { WorkingPlan };
