import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import {
  SettlementDecisionSchema,
  SettlementProposalWriteSchema,
  SettlementRunStatusSchema,
  type SettlementProposal,
  type SettlementRunStatus,
} from "../../core/models/settlement.types.js";
import { WorkflowConflictError } from "../errors.js";

export class SettlementRepository {
  constructor(private db: DatabaseSync) {}

  createRun(chapterId: string, sourceDraftId: string | null, status: SettlementRunStatus, error?: string | null): { id: string; status: SettlementRunStatus } {
    SettlementRunStatusSchema.parse(status);
    const id = uuidv4();
    this.db.prepare("INSERT INTO settlement_runs (id, chapter_id, source_draft_id, status, error) VALUES (?, ?, ?, ?, ?)")
      .run(id, chapterId, sourceDraftId, status, error ?? null);
    return { id, status };
  }

  updateRun(id: string, status: SettlementRunStatus, error?: string | null): { id: string; status: SettlementRunStatus } | null {
    SettlementRunStatusSchema.parse(status);
    const result = this.db.prepare(
      "UPDATE settlement_runs SET status = ?, error = ? WHERE id = ?",
    ).run(status, error ?? null, id);
    if (!result.changes) return null;
    return { id, status };
  }

  addProposal(input: Omit<SettlementProposal, "id" | "created_at" | "decided_at"> & { id?: string }): SettlementProposal {
    const id = input.id || uuidv4();
    const parsed = SettlementProposalWriteSchema.safeParse(input);
    if (!parsed.success) {
      throw new WorkflowConflictError("INVALID_SETTLEMENT_PROPOSAL", parsed.error.message);
    }
    if (parsed.data.origin === "analyzer" && (!parsed.data.source_draft_id || !parsed.data.quoted_evidence?.trim())) {
      throw new WorkflowConflictError("INVALID_SETTLEMENT_PROPOSAL", "Analyzer proposals require a source draft and quoted evidence");
    }
    this.db.prepare(`
      INSERT INTO settlement_proposals (
        id, project_id, chapter_id, source_draft_id, origin, kind, criticality, payload,
        quoted_evidence, confidence, decision, decision_note, prior_revision_id, resulting_revision_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.project_id,
      parsed.data.chapter_id,
      parsed.data.source_draft_id,
      parsed.data.origin,
      parsed.data.kind,
      parsed.data.criticality,
      JSON.stringify(parsed.data.payload),
      parsed.data.quoted_evidence,
      parsed.data.confidence,
      parsed.data.decision,
      parsed.data.decision_note,
      parsed.data.prior_revision_id,
      parsed.data.resulting_revision_id,
    );
    return this.getProposal(id)!;
  }

  getProposal(id: string): SettlementProposal | null {
    const row = this.db.prepare("SELECT * FROM settlement_proposals WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.format(row);
  }

  listForChapter(chapterId: string): SettlementProposal[] {
    const rows = this.db.prepare("SELECT * FROM settlement_proposals WHERE chapter_id = ? ORDER BY created_at ASC")
      .all(chapterId) as Record<string, unknown>[];
    return rows.map((row) => this.format(row));
  }

  decide(id: string, decision: SettlementProposal["decision"], note?: string | null, resultingRevisionId?: string | null): SettlementProposal {
    const existing = this.getProposal(id);
    if (!existing) throw new WorkflowConflictError("PROPOSAL_NOT_FOUND", `Proposal ${id} not found`);
    try {
      SettlementDecisionSchema.parse(decision);
    } catch {
      throw new WorkflowConflictError("INVALID_DECISION", `Unsupported settlement decision: ${String(decision)}`);
    }
    if (existing.decision !== "pending" && existing.decision !== "deferred") {
      throw new WorkflowConflictError("PROPOSAL_ALREADY_DECIDED", `Proposal ${id} is already ${existing.decision}`);
    }
    if (decision === "deferred" && existing.criticality === "continuity_critical") {
      throw new WorkflowConflictError("CRITICAL_CANNOT_DEFER", "Continuity-critical proposals cannot be deferred");
    }
    if (decision === "rejected" && existing.criticality === "continuity_critical" && existing.quoted_evidence && !note) {
      throw new WorkflowConflictError("DECISION_NOTE_REQUIRED", "Rejecting a critical evidenced proposal requires a decision note");
    }
    this.db.prepare(`
      UPDATE settlement_proposals
      SET decision = ?, decision_note = ?, resulting_revision_id = ?, decided_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(decision, note ?? null, resultingRevisionId ?? null, id);
    return this.getProposal(id)!;
  }

  updatePayload(id: string, payload: Record<string, unknown>): SettlementProposal {
    const existing = this.getProposal(id);
    if (!existing) throw new WorkflowConflictError("PROPOSAL_NOT_FOUND", `Proposal ${id} not found`);
    this.db.prepare("UPDATE settlement_proposals SET payload = ? WHERE id = ?")
      .run(JSON.stringify(payload), id);
    return this.getProposal(id)!;
  }

  private format(row: Record<string, unknown>): SettlementProposal {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      chapter_id: String(row.chapter_id),
      source_draft_id: row.source_draft_id ? String(row.source_draft_id) : null,
      origin: row.origin as SettlementProposal["origin"],
      kind: row.kind as SettlementProposal["kind"],
      criticality: row.criticality as SettlementProposal["criticality"],
      payload: JSON.parse(String(row.payload || "{}")),
      quoted_evidence: row.quoted_evidence ? String(row.quoted_evidence) : null,
      confidence: row.confidence == null ? null : Number(row.confidence),
      decision: row.decision as SettlementProposal["decision"],
      decision_note: row.decision_note ? String(row.decision_note) : null,
      prior_revision_id: row.prior_revision_id ? String(row.prior_revision_id) : null,
      resulting_revision_id: row.resulting_revision_id ? String(row.resulting_revision_id) : null,
      decided_at: row.decided_at ? String(row.decided_at) : null,
      created_at: String(row.created_at),
    };
  }
}
