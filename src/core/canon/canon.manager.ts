import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider } from "../providers/types.js";
import { CharacterGenerator, type GenerateCharactersOptions } from "./character.generator.js";
import { WorldGenerator, type GenerateWorldOptions } from "./world.generator.js";
import type { CanonEntity, CanonEntityCategory, GenerationOption } from "../models/index.js";

export class CanonManager {
  private charGenerator: CharacterGenerator;
  private worldGenerator: WorldGenerator;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {
    this.charGenerator = new CharacterGenerator(provider);
    this.worldGenerator = new WorldGenerator(provider);
  }

  async generateCharacterOptions(projectId: string, roles?: string[]): Promise<GenerationOption[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    if (!bible) throw new Error(`Active StoryBible not found for project ${projectId}`);

    const characters = await this.charGenerator.generateCharacters({ bible, roles });
    const optionPayloads = characters.map((c) => ({
      title: `${c.name} (${c.role || "Character"})`,
      summary: `${c.power_level || "Unknown Realm"} - ${c.personality_traits ? c.personality_traits.join(", ") : ""}`,
      payload: c as unknown as Record<string, unknown>,
    }));

    return this.repos.options.saveOptions(projectId, "character", optionPayloads);
  }

  commitCharacterOption(projectId: string, optionId: string): CanonEntity {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "character") {
      throw new Error(`Invalid character option ${optionId}`);
    }

    const payload = option.payload as unknown as CanonEntity;
    this.repos.options.selectOption(optionId);

    // Create or update in Canon
    const existing = this.repos.canon.getEntityByName(projectId, payload.name);
    if (existing) {
      return this.repos.canon.updateEntity(existing.id!, payload)!;
    }

    return this.repos.canon.createEntity(payload);
  }

  async generateWorldOptions(projectId: string): Promise<GenerationOption[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    if (!bible) throw new Error(`Active StoryBible not found for project ${projectId}`);

    const entities = await this.worldGenerator.generateWorldEntities({ bible });
    const optionPayloads = entities.map((e) => ({
      title: `${e.name} [${e.category.toUpperCase()}]`,
      summary: e.power_level || (e.personality_traits && e.personality_traits.length > 0 ? e.personality_traits.join(", ") : "World Entity"),
      payload: e as unknown as Record<string, unknown>,
    }));

    return this.repos.options.saveOptions(projectId, "world_rule", optionPayloads);
  }

  commitWorldOption(projectId: string, optionId: string): CanonEntity {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "world_rule") {
      throw new Error(`Invalid world option ${optionId}`);
    }

    const payload = option.payload as unknown as CanonEntity;
    this.repos.options.selectOption(optionId);

    const existing = this.repos.canon.getEntityByName(projectId, payload.name);
    if (existing) {
      return this.repos.canon.updateEntity(existing.id!, payload)!;
    }

    return this.repos.canon.createEntity(payload);
  }

  listCanon(projectId: string, category?: CanonEntityCategory): CanonEntity[] {
    return this.repos.canon.listEntities(projectId, category);
  }

  getActiveEntitiesForChapter(projectId: string, canonIds: string[]): CanonEntity[] {
    if (canonIds.length === 0) return [];
    return this.repos.canon.getEntitiesByIds(canonIds);
  }
}
