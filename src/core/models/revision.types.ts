import { z } from "zod";

export const RevisionTargetTypeSchema = z.enum([
  "story_arc",
  "canon_entity",
  "term",
  "plot_thread",
  "chapter_plan",
  "chapter_summary",
]);
export type RevisionTargetType = z.infer<typeof RevisionTargetTypeSchema>;

export const AuthoritativeRevisionSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  target_type: RevisionTargetTypeSchema,
  target_id: z.string(),
  parent_revision_id: z.string().nullable(),
  payload: z.record(z.unknown()),
  source_option_id: z.string().nullable(),
  source_proposal_id: z.string().nullable(),
  created_at: z.string(),
});
export type AuthoritativeRevision = z.infer<typeof AuthoritativeRevisionSchema>;

export const WorkingPlanSchema = z.object({
  title: z.string().min(1),
  summary: z.string(),
  // Keep the selected candidate bound to the editable working copy. The
  // camelCase form is the browser contract; the snake_case form is retained
  // for persisted/legacy clients and both are written when a candidate is
  // selected.
  sourceOptionId: z.string().min(1).nullable().optional(),
  source_option_id: z.string().min(1).nullable().optional(),
  pov_character_id: z.string().nullable().optional(),
  target_word_count: z.number().int().default(2000),
  tension_level: z.number().int().min(1).max(10).default(5),
  cliffhanger_hook: z.string().nullable().optional(),
  beats: z.array(z.unknown()).default([]),
  key_events: z.array(z.string()).default([]),
  active_canon_ids: z.array(z.string()).default([]),
  active_plot_thread_ids: z.array(z.string()).default([]),
});
export type WorkingPlan = z.infer<typeof WorkingPlanSchema>;
