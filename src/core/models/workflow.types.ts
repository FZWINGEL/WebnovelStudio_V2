import { z } from "zod";

export const GenerationFacetSchema = z.enum(["idle", "running", "failed", "cancelled", "partial"]);
export const PlanFacetSchema = z.enum(["missing", "candidate", "committed", "stale"]);
export const DraftFacetSchema = z.enum(["none", "candidate", "approved"]);
export const AuditFacetSchema = z.enum(["required", "passed", "blocked", "stale", "unavailable"]);
export const SettlementFacetSchema = z.enum(["not_started", "pending", "complete"]);
export const ContinuityFacetSchema = z.enum(["clean", "at_risk"]);
export const RunStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
]);

export const WorkflowReasonSchema = z.object({
  code: z.string(),
  message: z.string(),
  blocking: z.boolean().default(false),
});
export type WorkflowReason = z.infer<typeof WorkflowReasonSchema>;

export const WorkflowStateSchema = z.object({
  generation: GenerationFacetSchema,
  plan: PlanFacetSchema,
  draft: DraftFacetSchema,
  audit: AuditFacetSchema,
  settlement: SettlementFacetSchema,
  continuity: ContinuityFacetSchema,
  debtCount: z.number().int().nonnegative(),
  reasons: z.array(WorkflowReasonSchema),
});
export type WorkflowState = z.infer<typeof WorkflowStateSchema>;

export const GateResultSchema = z.object({
  allowed: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
});
export type GateResult = z.infer<typeof GateResultSchema>;

export type RunStatus = z.infer<typeof RunStatusSchema>;
