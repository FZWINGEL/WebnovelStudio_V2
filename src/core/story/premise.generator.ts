import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions } from "../providers/types.js";
import { PremiseCandidateSchema, type PremiseCandidate, type StoryBible } from "../models/index.js";

const PremiseResponseSchema = z.object({
  options: z.array(PremiseCandidateSchema).min(1),
});

export interface GeneratePremiseOptions {
  genre?: string;
  subGenre?: string;
  inspirationTradition?: string;
  themeHints?: string[];
  toneHint?: string;
  count?: number;
}

export class PremiseGenerator {
  constructor(private provider: ModelProvider) {}

  async generateOptions(opts: GeneratePremiseOptions, completion?: CompletionOptions): Promise<PremiseCandidate[]> {
    const count = opts.count || 3;
    const genre = opts.genre || "cultivation / xianxia";
    const subGenre = opts.subGenre ? ` (${opts.subGenre})` : "";
    const tradition = opts.inspirationTradition || "translated_cultivation";
    const tone = opts.toneHint || "Gripping, progression-oriented, rich worldbuilding, clean pacing";

    const prompt = `You are a master web novel architect and editor specializing in serialized progression fantasy, xianxia, and translated-style webnovels.
Generate ${count} distinct, highly creative, high-concept story premise proposals.

Story Requirements:
- Genre: ${genre}${subGenre}
- Inspiration Tradition: ${tradition}
- Tone Target: ${tone}
${opts.themeHints?.length ? `- Theme suggestions: ${opts.themeHints.join(", ")}` : ""}

For each proposal, provide:
1. title: Compelling web novel title
2. premise: A 2-4 sentence hook introducing the protagonist, unique cultivation cheat/mechanic/origin, and inciting incident
3. core_conflict: The primary antagonistic force, sect rivalry, or overarching danger
4. themes: 2-4 core themes (e.g. "Perseverance", "Dao of Alchemy", "Overcoming Fate")
5. tone_guidelines: Specific narrative tone instructions (e.g. "Measured pacing, dark cultivation realism, high payoff")
6. target_audience: Reader demographic description
7. serialization_hooks: 2-3 long-term mysteries or high-stakes milestones across 100+ chapters
8. forbidden_tropes: 2-3 specific overused tropes to strictly avoid
9. selling_points: 2-3 unique selling points that make this novel stand out`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are an expert webnovel development engine. Output strict JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const result = await this.provider.generateStructured(messages, PremiseResponseSchema, {
      temperature: 0.8,
      ...completion,
    });

    return result.options;
  }
}
