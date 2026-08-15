import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage } from "../providers/types.js";
import { DeterministicAuditor } from "./deterministic.auditor.js";
import { AuditIssueSchema, type AuditResult, type AuditIssue } from "../models/index.js";

const ConsistencyResponseSchema = z.object({
  passed: z.boolean(),
  l2_score: z.number().min(0).max(100),
  issues: z.array(AuditIssueSchema),
  summary: z.string(),
});

export class ConsistencyAuditor {
  private deterministicAuditor: DeterministicAuditor;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {
    this.deterministicAuditor = new DeterministicAuditor(repos);
  }

  async auditDraft(chapterId: string, prose: string): Promise<AuditResult> {
    // 1. Run L1 Deterministic checks first
    const l1Result = this.deterministicAuditor.auditDraft(chapterId, prose);

    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);

    const bible = this.repos.projects.getActiveStoryBible(chapter.project_id);
    const activeEntities = this.repos.canon.getEntitiesByIds(chapter.active_canon_ids);

    const prompt = `You are a continuity editor and consistency auditor for a web novel.
Audit the following chapter draft for narrative consistency, cultivation power scaling, character voices, and continuity.

Canon Context:
- Story Premise: ${bible?.premise || "N/A"}
- Chapter Target: ${chapter.summary}
- Active Entities:
${activeEntities.map((e) => `- ${e.name} (${e.role || "Character"}, Realm: ${e.power_level || "Unknown"}, Voice: ${e.voice_description || "Standard"})`).join("\n")}

Draft Prose to Audit:
"""
${prose}
"""

Check for:
1. Power Scaling / Feats: Did any character use abilities beyond their known realm?
2. Voice & Tone: Did dialogue drift into modern slang or break character persona?
3. Plot Holes / Missing Beats: Did the chapter skip required beat events?

Provide:
- passed: boolean (true if no critical contradictions)
- l2_score: integer 0-100
- issues: array of { type: "continuity" | "voice" | "pacing", severity: "info" | "warning" | "critical", message: string, location?: string, suggested_fix?: string }
- summary: 2-3 sentence audit summary`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are a master consistency auditor. Output valid JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    try {
      const l2Result = await this.provider.generateStructured(messages, ConsistencyResponseSchema, {
        temperature: 0.3,
      });

      const combinedIssues: AuditIssue[] = [...l1Result.issues, ...l2Result.issues];
      const combinedScore = Math.round((l1Result.l1_score + l2Result.l2_score) / 2);
      const passed = l1Result.passed && l2Result.passed;

      return {
        passed,
        l1_score: l1Result.l1_score,
        l2_score: l2Result.l2_score,
        issues: combinedIssues,
        word_count: l1Result.word_count,
        target_word_count: l1Result.target_word_count,
        summary: `L1 Score: ${l1Result.l1_score}%, L2 Score: ${l2Result.l2_score}%. ${l2Result.summary}`,
      };
    } catch {
      // If model audit fails, return deterministic L1 results gracefully
      return l1Result;
    }
  }
}
