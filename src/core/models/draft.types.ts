import { z } from "zod";

export const AuditIssueSchema = z.object({
  type: z.enum([
    "termbase",
    "word_count",
    "forbidden_phrase",
    "continuity",
    "voice",
    "pacing",
    "beat_coverage",
    "thread_deadline",
    "dead_character",
    "possession",
  ]),
  severity: z.enum(["info", "warning", "critical"]),
  message: z.string(),
  location: z.string().optional(),
  suggested_fix: z.string().optional(),
});
export type AuditIssue = z.infer<typeof AuditIssueSchema>;

export const AuditResultSchema = z.object({
  passed: z.boolean(),
  l1_score: z.number().min(0).max(100),
  l2_score: z.number().min(0).max(100).optional(),
  l2_status: z.enum(["not_run", "passed", "issues_found", "unavailable", "failed"]).optional(),
  issues: z.array(AuditIssueSchema),
  word_count: z.number().int(),
  target_word_count: z.number().int(),
  summary: z.string(),
});
export type AuditResult = z.infer<typeof AuditResultSchema>;

export const ChapterDraftSchema = z.object({
  id: z.string(),
  chapter_id: z.string(),
  version: z.number().int().default(1),
  prose: z.string(),
  word_count: z.number().int().default(0),
  model_name: z.string(),
  temperature: z.number().default(0.7),
  generation_time_ms: z.number().int().default(0),
  audit_summary: AuditResultSchema.optional().nullable(),
  is_approved: z.boolean().default(false),
  parent_draft_id: z.string().optional().nullable(),
  content_hash: z.string().optional().nullable(),
  origin: z.enum(["generated", "hand_edited", "repair", "beat_replacement"]).optional().nullable(),
  run_id: z.string().optional().nullable(),
  is_partial: z.boolean().default(false),
  created_at: z.string().optional(),
});
export type ChapterDraft = z.infer<typeof ChapterDraftSchema>;
export type ChapterDraftInput = Omit<z.input<typeof ChapterDraftSchema>, "id" | "version"> & {
  id?: string;
  version?: number;
};

export const GenerationOptionSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  stage: z.enum(["premise", "character", "world_rule", "outline", "beats", "draft", "term", "plot_thread"]),
  reference_id: z.string().optional().nullable(),
  option_index: z.number().int(),
  title: z.string(),
  summary: z.string().optional().nullable(),
  payload: z.record(z.unknown()),
  is_selected: z.boolean().default(false),
  source_run_id: z.string().optional().nullable(),
  status: z.enum(["active", "superseded", "discarded", "committed"]).optional().nullable(),
  parent_option_ids: z.array(z.string()).optional().nullable(),
  committed_at: z.string().optional().nullable(),
  comparison_json: z.record(z.unknown()).optional().nullable(),
  created_at: z.string().optional(),
});
export type GenerationOption = z.infer<typeof GenerationOptionSchema>;
export type GenerationOptionInput = Omit<z.input<typeof GenerationOptionSchema>, "id"> & {
  id?: string;
};
