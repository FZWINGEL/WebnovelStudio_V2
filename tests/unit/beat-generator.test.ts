import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories } from "../../src/db/repositories/index.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import { BeatGenerator } from "../../src/core/outline/beat.generator.js";
import type { CompletionOptions, ModelMessage } from "../../src/core/providers/types.js";

class NoBeatIdProvider extends MockProvider {
  override async generateStructured<T>(
    messages: ModelMessage[],
    schema: z.ZodType<T>,
    _options?: CompletionOptions,
  ): Promise<T> {
    const prompt = messages.map((m) => m.content).join(" ").toLowerCase();
    if (!prompt.includes("outliner and beat architect") && !prompt.includes("structured beat sheets")) {
      return super.generateStructured(messages, schema, _options);
    }
    return schema.parse({
      chapters: [
        {
          chapter_number: 1,
          title: "Slag Pit Shard",
          summary: "Han Chen finds a bronze shard while sorting furnace dross.",
          pov_character_name: "Han Chen",
          target_word_count: 2200,
          tension_level: 6,
          cliffhanger_hook: "The shard drinks a drop of blood and sinks into his dantian.",
          beats: [
            {
              order: 1,
              instruction: "Open on the slag pits and the quota board.",
              expected_characters: ["Han Chen"],
              target_words: 500,
            },
            {
              order: 2,
              instruction: "Steward Zhao arrives to demand charcoal.",
              expected_characters: ["Han Chen", "Steward Zhao"],
              target_words: 600,
            },
          ],
          key_events: ["Discovery of the bronze shard"],
          active_canon_names: [],
          active_plot_threads: [],
        },
      ],
    });
  }
}

describe("BeatGenerator structured payloads", () => {
  it("assigns beat ids when the model omits them", async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    const provider = new NoBeatIdProvider();
    const project = repos.projects.createProject({ title: "Missing Beat Ids", slug: "missing-beat-ids" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });

    const generator = new BeatGenerator(repos, provider);
    const options = await generator.generateBeatAlternatives(chapter.id);

    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      const beats = (option.payload.beats as Array<{ id?: string; instruction?: string }>) || [];
      expect(beats.length).toBeGreaterThan(0);
      for (const beat of beats) {
        expect(typeof beat.id).toBe("string");
        expect(beat.id?.length).toBeGreaterThan(0);
        expect(beat.instruction?.length).toBeGreaterThan(0);
      }
    }
    db.close();
  });

  it("accepts a single chapter object when the model omits the chapters wrapper", async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    class UnwrappedChapterProvider extends MockProvider {
      override async generateStructured<T>(
        messages: ModelMessage[],
        schema: z.ZodType<T>,
        _options?: CompletionOptions,
      ): Promise<T> {
        const prompt = messages.map((m) => m.content).join(" ").toLowerCase();
        if (!prompt.includes("outliner and beat architect") && !prompt.includes("structured beat sheets")) {
          return super.generateStructured(messages, schema, _options);
        }
        return schema.parse({
          chapter_number: 1,
          title: "Unwrapped Outline",
          summary: "A single chapter object without a chapters array.",
          pov_character_name: "Han Chen",
          beats: [
            { order: 1, instruction: "Han Chen sorts slag under the quota board." },
            { order: 2, instruction: "The bronze shard answers a drop of blood." },
          ],
          key_events: ["The shard binds"],
        });
      }
    }
    const provider = new UnwrappedChapterProvider();
    const project = repos.projects.createProject({ title: "Unwrapped Chapter", slug: "unwrapped-chapter" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
    const generator = new BeatGenerator(repos, provider);
    const options = await generator.generateBeatAlternatives(chapter.id);
    expect(options.length).toBeGreaterThan(0);
    const beats = (options[0]!.payload.beats as Array<{ id?: string }>) || [];
    expect(beats.length).toBeGreaterThan(0);
    expect(beats.every((beat) => typeof beat.id === "string" && beat.id.length > 0)).toBe(true);
    db.close();
  });

  it("assigns beat ids for alternative beat sheets wrapped as alternatives", async () => {
    const db = new DatabaseSync(":memory:");
    initializeSchema(db);
    const repos = createRepositories(db);
    class AlternativesProvider extends MockProvider {
      override async generateStructured<T>(
        messages: ModelMessage[],
        schema: z.ZodType<T>,
        _options?: CompletionOptions,
      ): Promise<T> {
        const prompt = messages.map((m) => m.content).join(" ").toLowerCase();
        if (!prompt.includes("outliner and beat architect") && !prompt.includes("structured beat sheets")) {
          return super.generateStructured(messages, schema, _options);
        }
        return schema.parse({
          alternatives: [
            {
              chapter_number: 1,
              title: "Pressure cut",
              summary: "A tighter beat sheet without model-issued ids.",
              pov_character_name: "Han Chen",
              beats: [{ order: 1, instruction: "The shard pulses once in the slag pit." }],
              key_events: ["The shard wakes"],
            },
          ],
        });
      }
    }
    const provider = new AlternativesProvider();
    const project = repos.projects.createProject({ title: "Alternatives Wrapper", slug: "alternatives-wrapper" });
    const bible = new StoryBibleManager(repos, provider);
    const premises = await bible.generatePremiseOptions(project.id, { count: 1 });
    bible.commitPremiseOption(project.id, premises[0]!.id);
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
    const generator = new BeatGenerator(repos, provider);
    const options = await generator.generateBeatAlternatives(chapter.id);
    const beats = (options[0]!.payload.beats as Array<{ id?: string }>) || [];
    expect(beats[0]?.id).toEqual(expect.any(String));
    expect(beats[0]!.id!.length).toBeGreaterThan(0);
    db.close();
  });
});
