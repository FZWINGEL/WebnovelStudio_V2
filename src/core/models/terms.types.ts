import { z } from "zod";

export const TermCategory = z.enum([
  "cultivation_realm",
  "technique",
  "herb_pill",
  "organization",
  "general"
]);
export type TermCategory = z.infer<typeof TermCategory>;

export const TermbaseEntrySchema = z.object({
  id: z.string(),
  project_id: z.string(),
  concept_id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  category: TermCategory,
  source_term: z.string().optional().nullable(),
  english_translation: z.string().min(1).max(100),
  pinyin: z.string().optional().nullable(),
  forbidden_substitutions: z.array(z.string()).default([]),
  required_context_note: z.string().optional().nullable(),
  is_locked: z.boolean().default(true),
  active_revision_id: z.string().optional().nullable(),
  retired_at: z.string().optional().nullable(),
  created_at: z.string().optional(),
});
export type TermbaseEntry = z.infer<typeof TermbaseEntrySchema>;
export type TermbaseEntryInput = Omit<z.input<typeof TermbaseEntrySchema>, "id" | "project_id"> & {
  id?: string;
  project_id?: string;
};

export const TermbaseCandidateSchema = TermbaseEntrySchema.omit({
  id: true,
  project_id: true,
  created_at: true,
});
export type TermbaseCandidate = z.infer<typeof TermbaseCandidateSchema>;
