import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage, CompletionOptions } from "../providers/types.js";
import { planningProvider, type PlanningCompletionOptions } from "../providers/planning-generation.js";
import { TermbaseCandidateSchema, type GenerationOption, type TermbaseEntry, type TermbaseEntryInput, type TermCategory } from "../models/index.js";
import { AuthoritativeCommitService } from "../commit/authoritative-commit.service.js";

const TermbaseExtractResponseSchema = z.object({
  terms: z.array(TermbaseCandidateSchema).min(1),
});

export class TermbaseManager {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  addTerm(term: TermbaseEntryInput & { project_id: string }): TermbaseEntry {
    const commit = new AuthoritativeCommitService(this.repos);
    const existing = this.repos.termbase.getTermByConcept(term.project_id, term.concept_id);
    commit.commitTermPayload(term.project_id, term as unknown as Record<string, unknown>);
    const saved = this.repos.termbase.getTermByConcept(term.project_id, term.concept_id);
    if (!saved) throw new Error("Term commit failed");
    if (existing && saved.id !== existing.id) {
      return saved;
    }
    return saved;
  }

  getTerms(projectId: string, category?: TermCategory): TermbaseEntry[] {
    return this.repos.termbase.listTerms(projectId, category);
  }

  async generateTermOptions(projectId: string, contextText: string, completion?: PlanningCompletionOptions): Promise<GenerationOption[]> {
    const project = this.repos.projects.getProject(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);

    const prompt = `You are a professional terminology and localization editor for web fiction.
Analyze the following story text / outline and extract key terminology that must be translated/rendered consistently.

Text to Analyze:
${contextText}

For each extracted term, specify:
- concept_id: Kebab-case unique identifier (e.g. "nascent-soul", "azure-cloud-sect", "foundation-pill")
- category: "cultivation_realm" | "technique" | "herb_pill" | "organization" | "general"
- source_term: Chinese original term or core concept name
- english_translation: The exact official English translation to enforce
- pinyin: Pinyin pronunciation with tones if applicable
- forbidden_substitutions: Array of incorrect or cheesy generic substitutions that should NEVER be used (e.g. ["Origin Baby", "Infant Soul"] for "Nascent Soul")
- required_context_note: Brief note on usage context
- is_locked: true`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are a master webnovel glossary and termbase extractor. Output strict JSON matching the schema.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const tracked = planningProvider(this.repos, this.provider, projectId, "term", completion);
    const result = await tracked.provider.generateStructured(messages, TermbaseExtractResponseSchema, {
      temperature: 0.5,
    });

    return this.repos.options.saveOptions(
      projectId,
      "term",
      result.terms.map((term) => ({
        title: term.english_translation,
        summary: term.concept_id,
        payload: term as unknown as Record<string, unknown>,
      })),
      null,
      tracked.runId,
    );
  }

  async autoExtractTerms(projectId: string, contextText: string): Promise<GenerationOption[]> {
    return this.generateTermOptions(projectId, contextText);
  }

  commitTermOption(projectId: string, optionId: string): TermbaseEntry {
    const option = this.repos.options.getOption(optionId);
    if (!option || option.project_id !== projectId || option.stage !== "term") {
      throw new Error(`Invalid term option ${optionId}`);
    }
    const commit = new AuthoritativeCommitService(this.repos);
    commit.commitOption(optionId);
    const conceptId = String(option.payload.concept_id || "");
    const saved = this.repos.termbase.getTermByConcept(projectId, conceptId);
    if (!saved) throw new Error("Term commit did not produce an authoritative row");
    return saved;
  }
}
