import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../providers/types.js";
import { PremiseGenerator, type GeneratePremiseOptions } from "./premise.generator.js";
import type { StoryBible, PremiseCandidate, GenerationOption } from "../models/index.js";

export class StoryBibleManager {
  private premiseGenerator: PremiseGenerator;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {
    this.premiseGenerator = new PremiseGenerator(provider);
  }

  async generatePremiseOptions(projectId: string, opts?: GeneratePremiseOptions): Promise<GenerationOption[]> {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

    const candidates = await this.premiseGenerator.generateOptions({
      genre: project.genre,
      subGenre: project.sub_genre || undefined,
      inspirationTradition: project.inspiration_tradition,
      ...opts,
    });

    // Clear previous unselected premise options
    this.repos.options.clearOptions(projectId, "premise");

    // Save candidates to generation_options for choice-first review
    const optionPayloads = candidates.map((c) => ({
      title: c.title,
      summary: c.premise,
      payload: c as unknown as Record<string, unknown>,
    }));

    return this.repos.options.saveOptions(projectId, "premise", optionPayloads);
  }

  getPremiseOptions(projectId: string): GenerationOption[] {
    return this.repos.options.listOptions(projectId, "premise");
  }

  commitPremiseOption(projectId: string, optionId: string): StoryBible {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "premise") {
      throw new Error(`Invalid premise option ${optionId}`);
    }

    const payload = option.payload as unknown as PremiseCandidate;

    // Mark option as selected
    this.repos.options.selectOption(optionId);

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

    return bible;
  }
}
