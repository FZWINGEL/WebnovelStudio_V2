import { DatabaseSync } from "node:sqlite";
import { v4 as uuidv4 } from "uuid";
import { assembleSegmentProse, type DraftSegment } from "../../core/models/segment.types.js";

export class SegmentRepository {
  constructor(private db: DatabaseSync) {}

  saveSegments(draftId: string, segments: Array<Omit<DraftSegment, "id" | "created_at"> & { id?: string }>): DraftSegment[] {
    this.db.prepare("DELETE FROM draft_segments WHERE draft_id = ?").run(draftId);
    const saved: DraftSegment[] = [];
    for (const segment of segments) {
      const id = segment.id || uuidv4();
      this.db.prepare(`
        INSERT INTO draft_segments (id, draft_id, beat_id, sequence, prose, source_run_id, parent_segment_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, draftId, segment.beat_id, segment.sequence, segment.prose, segment.source_run_id, segment.parent_segment_id);
      saved.push(this.getSegment(id)!);
    }
    return saved;
  }

  getSegment(id: string): DraftSegment | null {
    const row = this.db.prepare("SELECT * FROM draft_segments WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.format(row);
  }

  listForDraft(draftId: string): DraftSegment[] {
    const rows = this.db.prepare(
      "SELECT * FROM draft_segments WHERE draft_id = ? ORDER BY sequence ASC",
    ).all(draftId) as Record<string, unknown>[];
    return rows.map((row) => this.format(row));
  }

  assembledProse(draftId: string): string {
    return assembleSegmentProse(this.listForDraft(draftId));
  }

  private format(row: Record<string, unknown>): DraftSegment {
    return {
      id: String(row.id),
      draft_id: String(row.draft_id),
      beat_id: String(row.beat_id),
      sequence: Number(row.sequence),
      prose: String(row.prose),
      source_run_id: row.source_run_id ? String(row.source_run_id) : null,
      parent_segment_id: row.parent_segment_id ? String(row.parent_segment_id) : null,
      created_at: String(row.created_at),
    };
  }
}
