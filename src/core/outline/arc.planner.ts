import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage, CompletionOptions } from "../providers/types.js";
import { planningProvider, type PlanningCompletionOptions } from "../providers/planning-generation.js";
import { StoryArcCandidateSchema, type GenerationOption, type StoryArc } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";

const ArcPlanResponseSchema = z.object({
  arcs: z.array(StoryArcCandidateSchema).min(1),
});

export class ArcPlanner {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  async generateArcOptions(projectId: string, totalVolumes: number = 3, completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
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

    const tracked = planningProvider(this.repos, this.provider, projectId, "outline", completion);
    const result = await tracked.provider.generateStructured(messages, ArcPlanResponseSchema, {
      temperature: 0.7,
    });

    const optionPayloads = result.arcs.map((arc) => ({
      title: arc.title,
      summary: arc.summary,
      payload: arc as unknown as Record<string, unknown>,
    }));
    return this.repos.options.saveOptions(projectId, "outline", optionPayloads, null, tracked.runId);
  }

  async planArcs(projectId: string, totalVolumes: number = 3): Promise<GenerationOption[]> {
    return this.generateArcOptions(projectId, totalVolumes);
  }

  commitArcOption(projectId: string, optionId: string): StoryArc {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "outline") {
      throw new Error(`Invalid arc option ${optionId}`);
    }
    const commit = new AuthoritativeCommitService(this.repos);
    commit.commitOption(optionId);
    const arcNumber = Number(option.payload.arc_number);
    const arc = this.repos.plot.getArcByNumber(projectId, arcNumber);
    if (!arc) throw new Error("Arc commit did not produce an authoritative row");
    return arc;
  }
}
