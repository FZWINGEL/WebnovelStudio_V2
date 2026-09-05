import { z } from "zod";

export const AuditLayerSchema = z.enum(["l1", "l2"]);
export const AuditRunStatusSchema = z.enum(["not_run", "passed", "issues_found", "unavailable", "failed"]);
export const FindingSeveritySchema = z.enum(["info", "warning", "blocker"]);

export const AuditFindingRecordSchema = z.object({
  id: z.string(),
  audit_run_id: z.string(),
  draft_id: z.string(),
  layer: AuditLayerSchema,
  type: z.string(),
  severity: FindingSeveritySchema,
  message: z.string(),
  quoted_span: z.string().nullable(),
  suggested_fix: z.string().nullable(),
  created_at: z.string(),
});
export type AuditFindingRecord = z.infer<typeof AuditFindingRecordSchema>;

export const AuditRunRecordSchema = z.object({
  id: z.string(),
  draft_id: z.string(),
  layer: AuditLayerSchema,
  status: AuditRunStatusSchema,
  input_hash: z.string().nullable(),
  prose_hash: z.string().nullable(),
  plan_revision_id: z.string().nullable(),
  canon_revision_set_hash: z.string().nullable(),
  termbase_revision_set_hash: z.string().nullable(),
  rule_set_version: z.string().nullable(),
  score: z.number().nullable(),
  summary: z.string().nullable(),
  error: z.string().nullable(),
  created_at: z.string(),
});
export type AuditRunRecord = z.infer<typeof AuditRunRecordSchema>;
