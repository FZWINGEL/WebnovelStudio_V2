import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions } from "../providers/types.js";
import { CanonEntityCandidateSchema, type CanonEntityInput, type StoryBible } from "../models/index.js";

const WorldEntitiesResponseSchema = z.object({
  entities: z.array(CanonEntityCandidateSchema).min(1),
});

export interface GenerateWorldOptions {
  bible: StoryBible;
  categories?: Array<"realm" | "faction" | "location" | "item" | "rule">;
}

export class WorldGenerator {
  constructor(private provider: ModelProvider) {}

  async generateWorldEntities(opts: GenerateWorldOptions, completion?: CompletionOptions): Promise<CanonEntityInput[]> {
    const categories = opts.categories || ["realm", "faction", "location", "item"];

    const prompt = `You are a worldbuilding architect for a cultivation/progression fantasy web novel.
Generate foundational world entities for this novel across the requested categories: ${categories.join(", ")}.

Story Context:
- Premise: ${opts.bible.premise}
- Themes: ${opts.bible.themes.join(", ")}
- Tone: ${opts.bible.tone_guidelines}

Generate:
1. Cultivation Realms (category: "realm"): The progression hierarchy (e.g. Qi Condensation, Foundation Establishment, Core Formation, Nascent Soul) with power_rank ordered from 1 upwards.
2. Factions / Sects (category: "faction"): Starting sect and prominent rival sects with status, influence, and martial style.
3. Locations (category: "location"): Key starting geography (Outer Sect, Medicine Pavilion, Spirit Beast Forest, Ancestral Peaks).
4. Signature Items / Artifacts (category: "item"): Foundational treasures, pills, and divine artifacts.

For each entity provide:
- category: "realm" | "faction" | "location" | "item" | "rule"
- name: Name
- pinyin: Pinyin if applicable
- power_rank: Integer indicating tier
- attributes: Key traits, rules, or requirements`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are a master webnovel worldbuilder. Output valid JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const result = await this.provider.generateStructured(messages, WorldEntitiesResponseSchema, {
      temperature: 0.7,
      ...completion,
    });

    return result.entities.map((e) => ({
      ...e,
      project_id: opts.bible.project_id,
      status: e.status || "alive",
      aliases: e.aliases || [],
      personality_traits: e.personality_traits || [],
      secrets: e.secrets || [],
      goals: e.goals || [],
      attributes: e.attributes || {},
    }));
  }
}
