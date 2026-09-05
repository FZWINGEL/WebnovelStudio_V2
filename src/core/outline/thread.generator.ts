import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage, CompletionOptions } from "../providers/types.js";
import { planningProvider, type PlanningCompletionOptions } from "../providers/planning-generation.js";
import type { GenerationOption, PlotThread } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";

const ThreadOptionsSchema = z.object({
  threads: z.array(z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    category: z.enum(["main_plot", "sub_plot", "character_arc", "mystery"]).default("main_plot"),
    status: z.enum(["open", "progressing", "resolved", "dropped"]).default("open"),
    introduced_chapter: z.number().int().default(1),
    target_resolution_chapter: z.number().int().optional().nullable(),
    notes: z.string().optional().nullable(),
  })).min(1),
});

export class ThreadGenerator {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider,
  ) {}

  async generateThreadOptions(projectId: string, completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
    const bible = this.repos.projects.getActiveStoryBible(projectId);
    const messages: ModelMessage[] = [
      { role: "system", content: "You are a plot thread planner. Output valid JSON matching the schema." },
      {
        role: "user",
        content: `You are a plot thread planner for serialized web fiction.
Propose 2-3 inspectable plot-thread candidates.

Premise: ${bible?.premise || "A cultivation apprentice discovers a hidden cauldron."}
Core conflict: ${bible?.core_conflict || "Sect corruption and a concealed artifact."}

For each thread provide title, description, category, status, introduced_chapter, optional target_resolution_chapter, and notes.`,
      },
    ];
    const tracked = planningProvider(this.repos, this.provider, projectId, "plot_thread", completion);
    const result = await tracked.provider.generateStructured(messages, ThreadOptionsSchema, { temperature: 0.7 });
    return this.repos.options.saveOptions(
      projectId,
      "plot_thread",
      result.threads.map((thread) => ({
        title: thread.title,
        summary: thread.description,
        payload: thread,
      })),
      null,
      tracked.runId,
    );
  }

  commitThreadOption(projectId: string, optionId: string): PlotThread {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "plot_thread") {
      throw new Error(`Invalid plot thread option ${optionId}`);
    }
    const commit = new AuthoritativeCommitService(this.repos);
    const result = commit.commitOption(optionId);
    const title = String(option.payload.title || "");
    const thread = this.repos.plot.listThreads(projectId).find((row) => row.title === title)
      ?? this.repos.plot.getThread(result.revision.target_id);
    if (!thread) throw new Error("Thread commit did not produce an authoritative row");
    return thread;
  }
}
