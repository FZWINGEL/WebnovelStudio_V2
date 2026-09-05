import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../providers/types.js";
import { planningProvider, type PlanningCompletionOptions } from "../providers/planning-generation.js";
import { CharacterGenerator } from "./character.generator.js";
import { WorldGenerator } from "./world.generator.js";
import type { CanonEntity, CanonEntityCategory, GenerationOption } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";

export class CanonManager {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  async generateCharacterOptions(projectId: string, roles?: string[], completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    if (!bible) throw new Error(`Active StoryBible not found for project ${projectId}`);

    const tracked = planningProvider(this.repos, this.provider, projectId, "character", completion);
    const characters = await new CharacterGenerator(tracked.provider).generateCharacters({ bible, roles });
    const optionPayloads = characters.map((c) => ({
      title: `${c.name} (${c.role || "Character"})`,
      summary: `${c.power_level || "Unknown Realm"} - ${c.personality_traits ? c.personality_traits.join(", ") : ""}`,
      payload: c as unknown as Record<string, unknown>,
    }));

    return this.repos.options.saveOptions(projectId, "character", optionPayloads, null, tracked.runId);
  }

  commitCharacterOption(projectId: string, optionId: string): CanonEntity {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "character") {
      throw new Error(`Invalid character option ${optionId}`);
    }

    const payload = option.payload as unknown as CanonEntity;
    const commit = new AuthoritativeCommitService(this.repos);
    commit.commitOption(optionId);
    const entity = this.repos.canon.getEntityByName(projectId, payload.name);
    if (!entity) throw new Error("Character commit did not produce an authoritative row");
    return entity;
  }

  async generateWorldOptions(projectId: string, completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    if (!bible) throw new Error(`Active StoryBible not found for project ${projectId}`);

    const tracked = planningProvider(this.repos, this.provider, projectId, "world_rule", completion);
    const entities = await new WorldGenerator(tracked.provider).generateWorldEntities({ bible });
    const optionPayloads = entities.map((e) => ({
      title: `${e.name} [${e.category.toUpperCase()}]`,
      summary: e.power_level || (e.personality_traits && e.personality_traits.length > 0 ? e.personality_traits.join(", ") : "World Entity"),
      payload: e as unknown as Record<string, unknown>,
    }));

    return this.repos.options.saveOptions(projectId, "world_rule", optionPayloads, null, tracked.runId);
  }

  commitWorldOption(projectId: string, optionId: string): CanonEntity {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "world_rule") {
      throw new Error(`Invalid world option ${optionId}`);
    }

    const payload = option.payload as unknown as CanonEntity;
    const commit = new AuthoritativeCommitService(this.repos);
    commit.commitOption(optionId);
    const entity = this.repos.canon.getEntityByName(projectId, payload.name);
    if (!entity) throw new Error("World commit did not produce an authoritative row");
    return entity;
  }

  listCanon(projectId: string, category?: CanonEntityCategory): CanonEntity[] {
    return this.repos.canon.listEntities(projectId, category);
  }

  getActiveEntitiesForChapter(projectId: string, canonIds: string[]): CanonEntity[] {
    if (canonIds.length === 0) return [];
    return this.repos.canon.getEntitiesByIds(canonIds);
  }
}
