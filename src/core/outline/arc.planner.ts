import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage } from "../providers/types.js";
import { StoryArcCandidateSchema, type StoryArc } from "../models/index.js";

const ArcPlanResponseSchema = z.object({
  arcs: z.array(StoryArcCandidateSchema).min(1),
});

export class ArcPlanner {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  async planArcs(projectId: string, totalVolumes: number = 3): Promise<StoryArc[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    if (!bible) throw new Error(`Active StoryBible not found for project ${projectId}`);

    const prompt = `You are a chief narrative planner for a serialized web novel.
Plan ${totalVolumes} overarching story volumes / major story arcs for this novel.

Story Blueprint:
- Premise: ${bible.premise}
- Core Conflict: ${bible.core_conflict}
- Themes: ${bible.themes.join(", ")}
- Long-term Hooks: ${bible.serialization_hooks.join("; ")}

For each arc specify:
- arc_number: Integer (1, 2, 3...)
- title: Evocative arc title (e.g. "Volume 1: Rise in the Slag Trenches", "Volume 2: The Grand Sect Trial")
- summary: 3-5 sentence summary of the arc's progression, rising stakes, and climax
- goals: 3-4 milestone achievements (breakthroughs, defeats of key antagonists, obtaining key artifacts)
- start_chapter: Starting chapter number (e.g. 1)
- end_chapter: Estimated ending chapter number (e.g. 30)`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are a master web novel story planner. Output valid JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const result = await this.provider.generateStructured(messages, ArcPlanResponseSchema, {
      temperature: 0.7,
    });

    const savedArcs: StoryArc[] = [];
    for (const arc of result.arcs) {
      const saved = this.repos.plot.createArc({
        ...arc,
        project_id: projectId,
        goals: arc.goals || [],
      });
      savedArcs.push(saved);
    }

    return savedArcs;
  }
}
