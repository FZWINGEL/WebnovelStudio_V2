import type { Repositories } from "../../db/repositories/index.js";
import { FORBIDDEN_AI_CLICHES } from "../terms/deai.rules.js";
import type { AuditResult, AuditIssue, Chapter } from "../models/index.js";

export class DeterministicAuditor {
  constructor(private repos: Repositories) {}

  auditDraft(chapterId: string, prose: string): AuditResult {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);

    const issues: AuditIssue[] = [];
    const lowerProse = prose.toLowerCase();
    const wordCount = prose.trim().split(/\s+/).filter(Boolean).length;
    const targetWords = chapter.target_word_count || 2000;

    // 1. Word Count Compliance (Target +/- 20%)
    const minWords = Math.floor(targetWords * 0.75);
    const maxWords = Math.floor(targetWords * 1.35);
    if (wordCount < minWords) {
      issues.push({
        type: "word_count",
        severity: "warning",
        message: `Word count (${wordCount} words) is below the minimum target (${minWords} words).`,
        suggested_fix: "Expand scene descriptions or character interactions in key beats.",
      });
    } else if (wordCount > maxWords) {
      issues.push({
        type: "word_count",
        severity: "info",
        message: `Word count (${wordCount} words) exceeds maximum target (${maxWords} words).`,
      });
    }

    // 2. Forbidden AI Clichés Regex Scanner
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

    // 3. Termbase Forbidden Substitutions Check
    const terms = this.repos.termbase.listTerms(chapter.project_id);
    for (const term of terms) {
      if (term.forbidden_substitutions && term.forbidden_substitutions.length > 0) {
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
    }

    // Calculate L1 Score
    let score = 100;
    for (const issue of issues) {
      if (issue.severity === "critical") score -= 15;
      else if (issue.severity === "warning") score -= 5;
      else if (issue.severity === "info") score -= 1;
    }
    score = Math.max(0, score);

    const passed = !issues.some((i) => i.severity === "critical");

    return {
      passed,
      l1_score: score,
      issues,
      word_count: wordCount,
      target_word_count: targetWords,
      summary: issues.length === 0 
        ? "Deterministic L1 check passed with zero issues." 
        : `L1 check found ${issues.length} issue(s).`,
    };
  }
}
