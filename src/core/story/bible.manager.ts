import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../providers/types.js";
import { planningProvider, type PlanningCompletionOptions } from "../providers/planning-generation.js";
import { PremiseGenerator, type GeneratePremiseOptions } from "./premise.generator.js";
import { PremiseCandidateSchema, type StoryBible, type GenerationOption } from "../models/index.js";

export class StoryBibleManager {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  async generatePremiseOptions(projectId: string, opts?: GeneratePremiseOptions, completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

    const tracked = planningProvider(this.repos, this.provider, projectId, "premise", completion);
    const candidates = await new PremiseGenerator(tracked.provider).generateOptions({
      genre: project.genre,
      subGenre: project.sub_genre || undefined,
      inspirationTradition: project.inspiration_tradition,
      ...opts,
    });

    const optionPayloads = candidates.map((c) => ({
      title: c.title,
      summary: c.premise,
      payload: c as unknown as Record<string, unknown>,
    }));

    return this.repos.options.saveOptions(projectId, "premise", optionPayloads, null, tracked.runId);
  }

  getPremiseOptions(projectId: string): GenerationOption[] {
    return this.repos.options.listOptions(projectId, "premise");
  }

  commitPremiseOption(projectId: string, optionId: string): StoryBible {
    return this.repos.revisions.withTransaction(() => {
      const option = this.repos.options.getOption(optionId);
      if (!option || option.project_id !== projectId || option.stage !== "premise") {
        throw new Error(`Invalid premise option ${optionId}`);
      }

      const payload = PremiseCandidateSchema.parse(option.payload);

      // Update project title & summary if default
      this.repos.projects.updateProject(projectId, {
        title: payload.title,
        summary: payload.premise,
      });

      // Create and activate the StoryBible
      const bible = this.repos.projects.createStoryBible({
        project_id: projectId,
        premise: payload.premise,
        core_conflict: payload.core_conflict,
        themes: payload.themes || [],
        tone_guidelines: payload.tone_guidelines,
        target_audience: payload.target_audience || null,
        serialization_hooks: payload.serialization_hooks || [],
        forbidden_tropes: payload.forbidden_tropes || [],
        is_active: true,
      });

      this.repos.options.selectOption(optionId);
      this.repos.options.markCommitted(optionId);
      return bible;
    });
  }
}
