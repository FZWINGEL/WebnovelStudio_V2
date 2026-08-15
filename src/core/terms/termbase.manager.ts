import { z } from "zod";
import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage } from "../providers/types.js";
import { TermbaseCandidateSchema, type TermbaseEntry, type TermbaseEntryInput, type TermCategory } from "../models/index.js";

const TermbaseExtractResponseSchema = z.object({
  terms: z.array(TermbaseCandidateSchema).min(1),
});

export class TermbaseManager {
  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {}

  addTerm(term: TermbaseEntryInput & { project_id: string }): TermbaseEntry {
    const existing = this.repos.termbase.getTermByConcept(term.project_id, term.concept_id);
    if (existing) {
      return this.repos.termbase.updateTerm(existing.id, term)!;
    }
    return this.repos.termbase.createTerm(term);
  }

  getTerms(projectId: string, category?: TermCategory): TermbaseEntry[] {
    return this.repos.termbase.listTerms(projectId, category);
  }

  async autoExtractTerms(projectId: string, contextText: string): Promise<TermbaseEntry[]> {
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

    const result = await this.provider.generateStructured(messages, TermbaseExtractResponseSchema, {
      temperature: 0.5,
    });

    const savedTerms: TermbaseEntry[] = [];
    for (const term of result.terms) {
      const saved = this.addTerm({
        ...term,
        project_id: projectId,
        forbidden_substitutions: term.forbidden_substitutions || [],
      });
      savedTerms.push(saved);
    }

    return savedTerms;
  }
}
