import { z } from "zod";

export const PlotThreadSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  title: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(["main_plot", "sub_plot", "character_arc", "mystery"]).default("main_plot"),
  status: z.enum(["open", "progressing", "resolved", "dropped"]).default("open"),
  introduced_chapter: z.number().int().default(1),
  target_resolution_chapter: z.number().int().optional().nullable(),
  resolved_in_chapter: z.number().int().optional().nullable(),
  notes: z.string().optional().nullable(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type PlotThread = z.infer<typeof PlotThreadSchema>;
export type PlotThreadInput = Omit<z.input<typeof PlotThreadSchema>, "id" | "project_id"> & {
  id?: string;
  project_id?: string;
};

export const StoryArcSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  arc_number: z.number().int().positive(),
  title: z.string().min(1),
  summary: z.string().min(1),
  goals: z.array(z.string()).default([]),
  start_chapter: z.number().int().positive(),
  end_chapter: z.number().int().positive().optional().nullable(),
  created_at: z.string().optional(),
});
export type StoryArc = z.infer<typeof StoryArcSchema>;
export type StoryArcInput = Omit<z.input<typeof StoryArcSchema>, "id" | "project_id"> & {
  id?: string;
  project_id?: string;
};

export const StoryArcCandidateSchema = StoryArcSchema.omit({
  id: true,
  project_id: true,
  created_at: true,
});
export type StoryArcCandidate = z.infer<typeof StoryArcCandidateSchema>;

export const ChapterBeatSchema = z.object({
  id: z.string(),
  order: z.number().int().min(1),
  instruction: z.string().min(3),
  expected_characters: z.array(z.string()).default([]),
  target_words: z.number().int().min(50).max(10000).default(500),
  emotional_beat: z.string().optional(),
});
export type ChapterBeat = z.infer<typeof ChapterBeatSchema>;
export type ChapterBeatInput = z.input<typeof ChapterBeatSchema>;

export const ChapterSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  arc_id: z.string().optional().nullable(),
  chapter_number: z.number().int().positive(),
  title: z.string().min(1),
  summary: z.string().min(1),
  pov_character_id: z.string().optional().nullable(),
  target_word_count: z.number().int().min(200).max(20000).default(2000),
  tension_level: z.number().int().min(1).max(10).default(5),
  cliffhanger_hook: z.string().optional().nullable(),
  beats: z.array(ChapterBeatSchema).default([]),
  key_events: z.array(z.string()).default([]),
  active_canon_ids: z.array(z.string()).default([]),
  active_plot_thread_ids: z.array(z.string()).default([]),
  status: z.enum(["outlined", "drafting", "audited", "approved"]).default("outlined"),
  approved_draft_id: z.string().optional().nullable(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type Chapter = z.infer<typeof ChapterSchema>;
export type ChapterInput = Omit<z.input<typeof ChapterSchema>, "id" | "project_id"> & {
  id?: string;
  project_id?: string;
};
