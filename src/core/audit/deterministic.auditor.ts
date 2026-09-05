import type { Repositories } from "../../db/repositories/index.js";
import { FORBIDDEN_AI_CLICHES } from "../terms/deai.rules.js";
import type { AuditResult, AuditIssue, Chapter, CanonEntity } from "../models/index.js";
import { hashContent } from "../../db/repositories/draft.repo.js";
import { ApprovalService } from "./approval.service.js";
import { lengthNoun, measureTextLength } from "./length.units.js";

const SIGNIFICANT_TOKEN = /[a-zA-Z]{4,}|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u;

export class DeterministicAuditor {
  constructor(private repos: Repositories) {}

  auditDraft(chapterId: string, prose: string): AuditResult {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);
    const project = this.repos.projects.getProject(chapter.project_id);
    const issues: AuditIssue[] = [];
    const measured = measureTextLength(prose, project?.target_language);
    const targetWords = chapter.target_word_count || 2000;
    const unitLabel = lengthNoun(measured.unit);

    const minCount = Math.floor(targetWords * 0.75);
    const maxCount = Math.floor(targetWords * 1.35);
    if (measured.count < minCount) {
      issues.push({
        type: "word_count",
        severity: "warning",
        message: `Length (${measured.count} ${unitLabel}) is below the minimum target (${minCount} ${unitLabel}).`,
        suggested_fix: "Expand scene descriptions or character interactions in key beats.",
      });
    } else if (measured.count > maxCount) {
      issues.push({
        type: "word_count",
        severity: "info",
        message: `Length (${measured.count} ${unitLabel}) exceeds maximum target (${maxCount} ${unitLabel}).`,
      });
    }

    for (const phrase of FORBIDDEN_AI_CLICHES) {
      const regex = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      if (regex.test(prose)) {
        issues.push({
          type: "forbidden_phrase",
          severity: "warning",
          message: `Detected banned AI cliché: "${phrase}"`,
          location: phrase,
          suggested_fix: "Replace with tangible sensory descriptions or direct character actions.",
        });
      }
    }

    const terms = this.repos.termbase.listTerms(chapter.project_id);
    for (const term of terms) {
      if (!term.is_locked || !term.forbidden_substitutions?.length) continue;
      for (const forbidden of term.forbidden_substitutions) {
        const regex = new RegExp(`\\b${forbidden.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
        if (regex.test(prose)) {
          issues.push({
            type: "termbase",
            severity: "critical",
            message: `Forbidden term substitution found: "${forbidden}". Use "${term.english_translation}" instead.`,
            location: forbidden,
            suggested_fix: `Replace "${forbidden}" with official term "${term.english_translation}".`,
          });
        }
      }
    }

    issues.push(...this.beatCoverageIssues(chapter, prose));
    issues.push(...this.threadDeadlineIssues(chapter, prose));
    issues.push(...this.deadCharacterIssues(chapter, prose));
    issues.push(...this.possessionIssues(chapter, prose));

    let score = 100;
    for (const issue of issues) {
      if (issue.severity === "critical") score -= 15;
      else if (issue.severity === "warning") score -= 5;
      else if (issue.severity === "info") score -= 1;
    }
    score = Math.max(0, score);

    return {
      passed: !issues.some((i) => i.severity === "critical"),
      l1_score: score,
      issues,
      word_count: measured.count,
      target_word_count: targetWords,
      summary: issues.length === 0
        ? "Deterministic L1 check passed with zero issues."
        : `L1 check found ${issues.length} issue(s).`,
    };
  }

  persistForDraft(draftId: string): AuditResult {
    const draft = this.repos.chapters.getDraft(draftId) ?? this.repos.drafts.getDraft(draftId);
    if (!draft) throw new Error(`Draft ${draftId} not found`);
    const result = this.auditDraft(draft.chapter_id, draft.prose);
    const chapter = this.repos.chapters.getChapter(draft.chapter_id)!;
    const fp = new ApprovalService(this.repos).currentFingerprint(draft.chapter_id, draft.prose);
    const run = this.repos.audits.createRun({
      draft_id: draft.id,
      layer: "l1",
      status: result.passed ? "passed" : "issues_found",
      input_hash: fp.inputHash,
      prose_hash: fp.proseHash,
      plan_revision_id: chapter.active_plan_revision_id ?? null,
      canon_revision_set_hash: fp.canonHash,
      termbase_revision_set_hash: fp.termHash,
      rule_set_version: "l1-v2",
      score: result.l1_score,
      summary: result.summary,
    });
    for (const issue of result.issues) {
      this.repos.audits.addFinding({
        audit_run_id: run.id,
        draft_id: draft.id,
        layer: "l1",
        type: issue.type,
        severity: issue.severity === "critical" ? "blocker" : issue.severity === "warning" ? "warning" : "info",
        message: issue.message,
        quoted_span: issue.location ?? null,
        suggested_fix: issue.suggested_fix ?? null,
      });
    }
    this.repos.chapters.updateDraftAudit(draft.id, result);
    return result;
  }

  private beatCoverageIssues(chapter: Chapter, prose: string): AuditIssue[] {
    const issues: AuditIssue[] = [];
    const lower = prose.toLowerCase();
    for (const beat of chapter.beats || []) {
      const names = (beat.expected_characters || []).filter((name) => name.trim().length > 0);
      const nameHit = names.some((name) => lower.includes(name.toLowerCase()));
      const tokens = significantTokens(beat.instruction);
      const tokenHits = tokens.filter((token) => lower.includes(token)).length;
      const needed = tokens.length <= 1 ? 1 : 2;
      if (nameHit || tokenHits >= needed || tokens.length === 0) continue;
      issues.push({
        type: "beat_coverage",
        severity: "warning",
        message: `Beat ${beat.order} is not clearly covered in the prose.`,
        location: beat.instruction,
        suggested_fix: "Include the beat's expected characters or key action in the draft.",
      });
    }
    return issues;
  }

  private threadDeadlineIssues(chapter: Chapter, prose: string): AuditIssue[] {
    const issues: AuditIssue[] = [];
    const pinned = new Set(chapter.active_plot_thread_ids || []);
    const workingIds = Array.isArray((chapter.working_plan_json as { active_plot_thread_ids?: string[] } | null)?.active_plot_thread_ids)
      ? (chapter.working_plan_json as { active_plot_thread_ids: string[] }).active_plot_thread_ids
      : [];
    for (const id of workingIds) pinned.add(id);
    const threads = this.repos.plot.listThreads(chapter.project_id);
    const lower = prose.toLowerCase();
    for (const thread of threads) {
      if (!pinned.has(thread.id) && thread.status === "resolved") continue;
      if (thread.target_resolution_chapter == null) continue;
      if (thread.status === "resolved" || thread.status === "dropped") continue;
      if (thread.target_resolution_chapter < chapter.chapter_number && pinned.has(thread.id)) {
        issues.push({
          type: "thread_deadline",
          severity: "warning",
          message: `Pinned thread "${thread.title}" is overdue (due chapter ${thread.target_resolution_chapter}).`,
          location: thread.title,
        });
        continue;
      }
      if (thread.target_resolution_chapter === chapter.chapter_number && pinned.has(thread.id)) {
        const tokens = significantTokens(thread.title);
        if (tokens.length > 0 && !tokens.some((token) => lower.includes(token))) {
          issues.push({
            type: "thread_deadline",
            severity: "warning",
            message: `Thread "${thread.title}" is due this chapter but is not evidenced in the prose.`,
            location: thread.title,
          });
        }
      }
    }
    return issues;
  }

  private deadCharacterIssues(chapter: Chapter, prose: string): AuditIssue[] {
    const issues: AuditIssue[] = [];
    const lower = prose.toLowerCase();
    const expected = new Set(
      (chapter.beats || []).flatMap((beat) => beat.expected_characters || []).map((name) => name.toLowerCase()),
    );
    const activeIds = new Set(chapter.active_canon_ids || []);
    const entities = this.repos.canon.listEntities(chapter.project_id);
    for (const entity of entities) {
      if (entity.category !== "character" || entity.status !== "dead") continue;
      const names = [entity.name, ...(entity.aliases || [])].filter(Boolean);
      const mentioned = names.some((name) => lower.includes(name.toLowerCase()));
      if (!mentioned) continue;
      const listed = activeIds.has(entity.id) || names.some((name) => expected.has(name.toLowerCase()));
      if (!listed) continue;
      issues.push({
        type: "dead_character",
        severity: "critical",
        message: `Dead character "${entity.name}" appears as an active presence in this chapter.`,
        location: entity.name,
        suggested_fix: "Remove the appearance or settle a status change before treating them as present.",
      });
    }
    return issues;
  }

  private possessionIssues(chapter: Chapter, _prose: string): AuditIssue[] {
    const issues: AuditIssue[] = [];
    const entities = this.repos.canon.listEntities(chapter.project_id);
    const activeIds = new Set(chapter.active_canon_ids || []);
    const byId = new Map(entities.map((entity) => [entity.id, entity]));
    const ownersByItem = new Map<string, string[]>();

    const record = (itemKey: string, ownerId: string) => {
      const list = ownersByItem.get(itemKey) || [];
      if (!list.includes(ownerId)) list.push(ownerId);
      ownersByItem.set(itemKey, list);
    };

    for (const entity of entities) {
      if (entity.category === "item") {
        const ownerId = structuredOwnerId(entity);
        if (ownerId) record(itemKeyFor(entity), ownerId);
      }
      const held = structuredPossessions(entity);
      for (const item of held) record(item, entity.id);
    }

    for (const [item, owners] of ownersByItem) {
      const unique = owners.filter((id) => {
        const entity = byId.get(id);
        return entity && (!activeIds.size || activeIds.has(id) || entity.category === "item");
      });
      const distinctCharacters = unique.filter((id) => byId.get(id)?.category === "character");
      if (distinctCharacters.length < 2) continue;
      const names = distinctCharacters.map((id) => byId.get(id)?.name || id);
      issues.push({
        type: "possession",
        severity: "critical",
        message: `Structured possession contradiction for "${item}": claimed by ${names.join(" and ")}.`,
        location: item,
        suggested_fix: "Settle a single owner before drafting, or keep the item with its recorded owner.",
      });
    }
    return issues;
  }
}

function significantTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-zA-Z\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/)
    .filter((token) => (SIGNIFICANT_TOKEN.test(token) && token.length >= 4) || /[\u3400-\u9fff]/.test(token));
}

function structuredOwnerId(entity: CanonEntity): string | null {
  const attrs = entity.attributes || {};
  const value = attrs.owner_id ?? attrs.possessed_by ?? attrs.ownerId;
  return typeof value === "string" && value ? value : null;
}

function structuredPossessions(entity: CanonEntity): string[] {
  const attrs = entity.attributes || {};
  const raw = attrs.possessions ?? attrs.inventory;
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item).trim().toLowerCase()).filter(Boolean);
}

function itemKeyFor(entity: CanonEntity): string {
  return entity.name.trim().toLowerCase();
}
