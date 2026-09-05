import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions } from "../providers/types.js";
import { CanonEntityCandidateSchema, type CanonEntityInput, type StoryBible } from "../models/index.js";

const CharacterResponseSchema = z.object({
  characters: z.array(CanonEntityCandidateSchema).min(1),
});

export interface GenerateCharactersOptions {
  bible: StoryBible;
  roles?: string[];
  count?: number;
  settingHint?: string;
}

export class CharacterGenerator {
  constructor(private provider: ModelProvider) {}

  async generateCharacters(opts: GenerateCharactersOptions, completion?: CompletionOptions): Promise<CanonEntityInput[]> {
    const roles = opts.roles || ["Protagonist", "Arrogant Sect Disciple", "Enigmatic Mentor / Elder"];
    const prompt = `You are a character designer for a high-quality serialized web novel.
Generate ${opts.count || roles.length} distinct characters fitting the story bible.

Story Context:
- Premise: ${opts.bible.premise}
- Core Conflict: ${opts.bible.core_conflict}
- Tone: ${opts.bible.tone_guidelines}
- Requested Roles: ${roles.join(", ")}
${opts.settingHint ? `- Setting Details: ${opts.settingHint}` : ""}

For each character, include:
- category: "character"
- name: Full name (authentic Chinese pinyin or fantasy name)
- aliases: Array of titles/courtesy names/epithets
- pinyin: Accurate pronunciation with tone marks if applicable
- power_level: Current cultivation realm/tier (e.g. "Qi Condensation Layer 4", "Foundation Establishment Early Stage")
- power_rank: Numerical power tier for comparative ranking (1 = beginner, 100 = god)
- role: Character's narrative role (e.g. "Protagonist", "Rival", "Mentor")
- personality_traits: 3-5 distinct adjectives
- voice_description: Distinct speech pattern, vocabulary register, mannerisms
- secrets: 1-2 hidden secrets or hidden bloodlines
- goals: 1-2 immediate and long-term desires
- status: "alive"
- attributes: Additional metadata (spirit roots, sect affiliation, weapons)
- introduced_in_chapter: 1`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are a master character designer. Output valid JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const result = await this.provider.generateStructured(messages, CharacterResponseSchema, {
      temperature: 0.8,
      ...completion,
    });

    return result.characters.map((c) => ({
      ...c,
      project_id: opts.bible.project_id,
      category: "character",
      status: c.status || "alive",
      aliases: c.aliases || [],
      personality_traits: c.personality_traits || [],
      secrets: c.secrets || [],
      goals: c.goals || [],
      attributes: c.attributes || {},
    }));
  }
}
