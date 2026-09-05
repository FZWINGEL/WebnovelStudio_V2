import { z } from "zod";

export const ProjectSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(200),
  slug: z.string().min(1).max(200),
  genre: z.string().default("cultivation"),
  sub_genre: z.string().optional().nullable(),
  target_language: z.string().default("en"),
  inspiration_tradition: z.string().default("translated_cultivation"),
  summary: z.string().optional().nullable(),
  continuity_dirty_from_chapter: z.number().int().optional().nullable(),
  terminology_reviewed: z.boolean().default(false),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectInput = Omit<z.input<typeof ProjectSchema>, "id"> & { id?: string };

export const StoryBibleSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  premise: z.string().min(10),
  core_conflict: z.string().min(10),
  themes: z.array(z.string()).min(1),
  tone_guidelines: z.string().min(5),
  target_audience: z.string().optional().nullable(),
  serialization_hooks: z.array(z.string()).default([]),
  forbidden_tropes: z.array(z.string()).default([]),
  version: z.number().int().default(1),
  is_active: z.boolean().default(true),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type StoryBible = z.infer<typeof StoryBibleSchema>;
export type StoryBibleInput = Omit<z.input<typeof StoryBibleSchema>, "id"> & { id?: string };

export const PremiseCandidateSchema = z.object({
  title: z.string(),
  premise: z.string(),
  core_conflict: z.string(),
  themes: z.array(z.string()),
  tone_guidelines: z.string(),
  target_audience: z.string().optional(),
  serialization_hooks: z.array(z.string()),
  forbidden_tropes: z.array(z.string()),
  selling_points: z.array(z.string()).optional(),
});
export type PremiseCandidate = z.infer<typeof PremiseCandidateSchema>;
