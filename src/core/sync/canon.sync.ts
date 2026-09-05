import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage } from "../providers/types.js";
import type { CanonEntityCategory } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";

export const CanonProposalSchema = z.object({
  category: z.enum(["character", "location", "faction", "realm", "item", "rule"]),
  name: z.string().min(1),
  action: z.enum(["create", "update_realm", "update_status", "add_item"]),
  details: z.string(),
  new_power_level: z.string().optional(),
  new_status: z.enum(["alive", "dead", "unknown", "sealed"]).optional(),
});
export type CanonProposal = z.infer<typeof CanonProposalSchema>;

const SyncResponseSchema = z.object({
  proposals: z.array(CanonProposalSchema),
});

export class CanonSyncEngine {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  async analyzeDraftForCanonUpdates(chapterId: string, prose: string): Promise<CanonProposal[]> {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);

    const canonEntities = this.repos.canon.listEntities(chapter.project_id);

    const prompt = `You are a canon synchronizer and continuity archivist for a web novel.
Read the following chapter draft and determine if any NEW canon facts should be recorded or updated in the world database.

Existing Known Canon Entities:
${canonEntities.map((e) => `- ${e.name} [${e.category.toUpperCase()}]: Realm=${e.power_level || "N/A"}, Status=${e.status}`).join("\n")}

Approved Chapter ${chapter.chapter_number} Prose:
"""
${prose}
"""

Extract:
1. Newly introduced characters (names, estimated realm/role)
2. Newly obtained items, weapons, or ancient treasures
3. Cultivation realm breakthroughs achieved by characters
4. Major status changes (e.g. death of an enemy, formation of a new alliance)

Provide:
- proposals: Array of { category, name, action: "create" | "update_realm" | "update_status" | "add_item", details, new_power_level?, new_status? }`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are an expert webnovel continuity archivist. Output valid JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const result = await this.provider.generateStructured(messages, SyncResponseSchema, {
      temperature: 0.4,
    });

    return result.proposals;
  }

  applyProposal(projectId: string, proposal: CanonProposal): void {
    const commit = new AuthoritativeCommitService(this.repos);
    const existing = this.repos.canon.getEntityByName(projectId, proposal.name);

    if (proposal.action === "create" || !existing) {
      commit.commitCanonPayload(projectId, {
        category: proposal.category as CanonEntityCategory,
        name: proposal.name,
        power_level: proposal.new_power_level || null,
        status: proposal.new_status || "alive",
        personality_traits: [proposal.details],
      });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (proposal.new_power_level) updates.power_level = proposal.new_power_level;
    if (proposal.new_status) updates.status = proposal.new_status;
    if (proposal.details) updates.personality_traits = [...(existing.personality_traits || []), proposal.details];
    commit.editCanon(existing.id, updates);
  }
}
