import { z } from "zod";

export const CanonEntityCategory = z.enum([
  "character",
  "location",
  "faction",
  "realm",
  "item",
  "rule"
]);
export type CanonEntityCategory = z.infer<typeof CanonEntityCategory>;

export const CanonEntitySchema = z.object({
  id: z.string(),
  project_id: z.string(),
  category: CanonEntityCategory,
  name: z.string().min(1).max(100),
  aliases: z.array(z.string()).default([]),
  pinyin: z.string().optional().nullable(),
  power_level: z.string().optional().nullable(),
  power_rank: z.number().int().default(0),
  role: z.string().optional().nullable(),
  personality_traits: z.array(z.string()).default([]),
  voice_description: z.string().optional().nullable(),
  secrets: z.array(z.string()).default([]),
  goals: z.array(z.string()).default([]),
  status: z.enum(["alive", "dead", "unknown", "sealed"]).default("alive"),
  attributes: z.record(z.unknown()).default({}),
  introduced_in_chapter: z.number().int().positive().optional().nullable(),
  active_revision_id: z.string().optional().nullable(),
  retired_at: z.string().optional().nullable(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type CanonEntity = z.infer<typeof CanonEntitySchema>;
export type CanonEntityInput = Omit<z.input<typeof CanonEntitySchema>, "id" | "project_id"> & {
  id?: string;
  project_id?: string;
};

export const CanonEntityCandidateSchema = CanonEntitySchema.omit({
  id: true,
  project_id: true,
  created_at: true,
  updated_at: true,
});
export type CanonEntityCandidate = z.infer<typeof CanonEntityCandidateSchema>;
