import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import { hashContent } from "./draft.repo.js";
import type { AuditFindingRecord, AuditRunRecord } from "../../core/models/audit.types.js";

export class AuditRepository {
  constructor(private db: DatabaseSync) {}

  createRun(input: {
    draft_id: string;
    layer: "l1" | "l2";
    status: AuditRunRecord["status"];
    input_hash?: string | null;
    prose_hash?: string | null;
    plan_revision_id?: string | null;
    canon_revision_set_hash?: string | null;
    termbase_revision_set_hash?: string | null;
    rule_set_version?: string | null;
    score?: number | null;
    summary?: string | null;
    error?: string | null;
  }): AuditRunRecord {
    const id = uuidv4();
    this.db.prepare(`
      INSERT INTO audit_runs (
        id, draft_id, layer, status, input_hash, prose_hash, plan_revision_id,
        canon_revision_set_hash, termbase_revision_set_hash, rule_set_version, score, summary, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.draft_id,
      input.layer,
      input.status,
      input.input_hash ?? null,
      input.prose_hash ?? null,
      input.plan_revision_id ?? null,
      input.canon_revision_set_hash ?? null,
      input.termbase_revision_set_hash ?? null,
      input.rule_set_version ?? "l1-v1",
      input.score ?? null,
      input.summary ?? null,
      input.error ?? null,
    );
    return this.getRun(id)!;
  }

  getRun(id: string): AuditRunRecord | null {
    const row = this.db.prepare("SELECT * FROM audit_runs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.formatRun(row);
  }

  latestL1(draftId: string): AuditRunRecord | null {
    const row = this.db.prepare(
      "SELECT * FROM audit_runs WHERE draft_id = ? AND layer = 'l1' ORDER BY created_at DESC, rowid DESC LIMIT 1",
    ).get(draftId) as Record<string, unknown> | undefined;
    return row ? this.formatRun(row) : null;
  }

  latestL2(draftId: string): AuditRunRecord | null {
    const row = this.db.prepare(
      "SELECT * FROM audit_runs WHERE draft_id = ? AND layer = 'l2' ORDER BY created_at DESC, rowid DESC LIMIT 1",
    ).get(draftId) as Record<string, unknown> | undefined;
    return row ? this.formatRun(row) : null;
  }

  listQualityDebt(projectId: string): Array<AuditFindingRecord & { rationale: string; chapter_id: string }> {
    const rows = this.db.prepare(`
      SELECT f.*, w.rationale, d.chapter_id
      FROM finding_waivers w
      JOIN audit_findings f ON f.id = w.finding_id
      JOIN chapter_drafts d ON d.id = f.draft_id
      JOIN chapters c ON c.id = d.chapter_id
      WHERE c.project_id = ?
      ORDER BY w.rowid DESC
    `).all(projectId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      ...this.getFinding(String(row.id))!,
      rationale: String(row.rationale),
      chapter_id: String(row.chapter_id),
    }));
  }

  addFinding(input: Omit<AuditFindingRecord, "id" | "created_at"> & { id?: string }): AuditFindingRecord {
    const id = input.id || uuidv4();
    this.db.prepare(`
      INSERT INTO audit_findings (
        id, audit_run_id, draft_id, layer, type, severity, message, quoted_span, suggested_fix
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.audit_run_id, input.draft_id, input.layer, input.type, input.severity, input.message, input.quoted_span, input.suggested_fix);
    return this.getFinding(id)!;
  }

  getFinding(id: string): AuditFindingRecord | null {
    const row = this.db.prepare("SELECT * FROM audit_findings WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      audit_run_id: String(row.audit_run_id),
      draft_id: String(row.draft_id),
      layer: row.layer as AuditFindingRecord["layer"],
      type: String(row.type),
      severity: row.severity as AuditFindingRecord["severity"],
      message: String(row.message),
      quoted_span: row.quoted_span ? String(row.quoted_span) : null,
      suggested_fix: row.suggested_fix ? String(row.suggested_fix) : null,
      created_at: String(row.created_at),
    };
  }

  listFindings(auditRunId: string): AuditFindingRecord[] {
    const rows = this.db.prepare("SELECT * FROM audit_findings WHERE audit_run_id = ?").all(auditRunId) as Record<string, unknown>[];
    return rows.map((row) => this.getFinding(String(row.id))!);
  }

  addWaiver(findingId: string, rationale: string): { id: string; finding_id: string; rationale: string } {
    const id = uuidv4();
    this.db.prepare("INSERT INTO finding_waivers (id, finding_id, rationale) VALUES (?, ?, ?)").run(id, findingId, rationale);
    return { id, finding_id: findingId, rationale };
  }

  listWaivers(findingId: string): Array<{ id: string; finding_id: string; rationale: string }> {
    return this.db.prepare("SELECT id, finding_id, rationale FROM finding_waivers WHERE finding_id = ?").all(findingId) as Array<{
      id: string;
      finding_id: string;
      rationale: string;
    }>;
  }

  currentInputHash(chapter: { active_plan_revision_id?: string | null; project_id: string }, prose: string, reposCanonHash: string, reposTermHash: string): string {
    return hashContent([chapter.active_plan_revision_id || "", reposCanonHash, reposTermHash, "l1-v1", hashContent(prose)].join("|"));
  }

  private formatRun(row: Record<string, unknown>): AuditRunRecord {
    return {
      id: String(row.id),
      draft_id: String(row.draft_id),
      layer: row.layer as AuditRunRecord["layer"],
      status: row.status as AuditRunRecord["status"],
      input_hash: row.input_hash ? String(row.input_hash) : null,
      prose_hash: row.prose_hash ? String(row.prose_hash) : null,
      plan_revision_id: row.plan_revision_id ? String(row.plan_revision_id) : null,
      canon_revision_set_hash: row.canon_revision_set_hash ? String(row.canon_revision_set_hash) : null,
      termbase_revision_set_hash: row.termbase_revision_set_hash ? String(row.termbase_revision_set_hash) : null,
      rule_set_version: row.rule_set_version ? String(row.rule_set_version) : null,
      score: row.score == null ? null : Number(row.score),
      summary: row.summary ? String(row.summary) : null,
      error: row.error ? String(row.error) : null,
      created_at: String(row.created_at),
    };
  }
}
