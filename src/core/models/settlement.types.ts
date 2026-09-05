import { z } from "zod";

export const SettlementKindSchema = z.enum([
  "summary",
  "character_state",
  "power",
  "inventory",
  "new_entity",
  "timeline",
  "thread_status",
  "term",
  "hook",
]);
export const SettlementDecisionSchema = z.enum(["pending", "accepted", "rejected", "deferred"]);
export const SettlementCriticalitySchema = z.enum(["continuity_critical", "deferrable"]);
export const SettlementOriginSchema = z.enum(["analyzer", "author"]);
export const SettlementRunStatusSchema = z.enum(["running", "completed", "unavailable", "failed"]);

export const SettlementSummaryPayloadSchema = z.object({
  actual_summary: z.string().trim().min(1),
  actual_hook: z.string().trim().nullable().optional(),
  source_draft_id: z.string().min(1),
  source: z.enum(["analyzer", "manual"]).optional(),
});

export const SettlementAnalysisProposalSchema = z.object({
  kind: SettlementKindSchema,
  criticality: SettlementCriticalitySchema,
  payload: z.record(z.unknown()),
  quoted_evidence: z.string().trim().min(1),
  source_draft_id: z.string().min(1).optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  prior_revision_id: z.string().nullable().optional(),
});

export const SettlementAnalysisResponseSchema = z.object({
  summary: z.object({
    actual_summary: z.string().trim().min(1),
    actual_hook: z.string().trim().nullable().optional(),
    quoted_evidence: z.string().trim().min(1),
    source_draft_id: z.string().min(1).optional(),
  }),
  source_draft_id: z.string().min(1).optional(),
  proposals: z.array(SettlementAnalysisProposalSchema),
});

export const SettlementProposalSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  chapter_id: z.string(),
  source_draft_id: z.string().nullable(),
  origin: SettlementOriginSchema,
  kind: SettlementKindSchema,
  criticality: SettlementCriticalitySchema,
  payload: z.record(z.unknown()),
  quoted_evidence: z.string().nullable(),
  confidence: z.number().nullable(),
  decision: SettlementDecisionSchema,
  decision_note: z.string().nullable(),
  prior_revision_id: z.string().nullable(),
  resulting_revision_id: z.string().nullable(),
  decided_at: z.string().nullable(),
  created_at: z.string(),
});
export const SettlementProposalWriteSchema = SettlementProposalSchema.omit({ id: true, created_at: true, decided_at: true });
export type SettlementProposal = z.infer<typeof SettlementProposalSchema>;
export type SettlementSummaryPayload = z.infer<typeof SettlementSummaryPayloadSchema>;
export type SettlementAnalysisResponse = z.infer<typeof SettlementAnalysisResponseSchema>;
export type SettlementRunStatus = z.infer<typeof SettlementRunStatusSchema>;
