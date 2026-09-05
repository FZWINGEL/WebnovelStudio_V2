import type { ContextReceipt } from "../../db/repositories/draft.repo.js";
import type { ContextSourceRecord } from "../models/context.types.js";

export interface ReceiptDiff {
  added: ContextSourceRecord[];
  removed: ContextSourceRecord[];
  changed: Array<{ id: string; before: ContextSourceRecord; after: ContextSourceRecord }>;
}

export function asSourceRecords(value: unknown): ContextSourceRecord[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const record = row as Record<string, unknown>;
    return {
      id: String(record.id ?? ""),
      kind: String(record.kind ?? "unknown"),
      included: Boolean(record.included),
      reason: String(record.reason ?? ""),
      dropReason: record.dropReason ? String(record.dropReason) : record.drop_reason ? String(record.drop_reason) : undefined,
      revisionId: record.revisionId == null && record.revision_id == null ? null : String(record.revisionId ?? record.revision_id),
      knowledgeScope: record.knowledgeScope ? String(record.knowledgeScope) : record.knowledge_scope ? String(record.knowledge_scope) : undefined,
      truncated: record.truncated == null ? undefined : Boolean(record.truncated),
      tokenEstimate: record.tokenEstimate == null && record.token_estimate == null
        ? undefined
        : Number(record.tokenEstimate ?? record.token_estimate),
    };
  });
}

export function publicReceipt(receipt: ContextReceipt) {
  return {
    id: receipt.id,
    projectId: receipt.project_id,
    chapterId: receipt.chapter_id,
    planRevisionId: receipt.plan_revision_id,
    canonRevisionSetHash: receipt.canon_revision_set_hash,
    termbaseRevisionSetHash: receipt.termbase_revision_set_hash,
    sources: asSourceRecords(receipt.sources_json),
    includedSources: asSourceRecords(receipt.sources_json).filter((s) => s.included),
    droppedSources: asSourceRecords(receipt.sources_json).filter((s) => !s.included),
    systemMessage: receipt.system_message,
    userMessage: receipt.user_message,
    providerOptions: receipt.provider_options,
    createdAt: receipt.created_at,
  };
}

export function diffReceipts(before: ContextReceipt, after: ContextReceipt): ReceiptDiff {
  const left = new Map(asSourceRecords(before.sources_json).map((s) => [s.id, s]));
  const right = new Map(asSourceRecords(after.sources_json).map((s) => [s.id, s]));
  const added: ContextSourceRecord[] = [];
  const removed: ContextSourceRecord[] = [];
  const changed: ReceiptDiff["changed"] = [];
  for (const [id, source] of right) {
    const prior = left.get(id);
    if (!prior) added.push(source);
    else if (JSON.stringify(prior) !== JSON.stringify(source)) {
      changed.push({ id, before: prior, after: source });
    }
  }
  for (const [id, source] of left) {
    if (!right.has(id)) removed.push(source);
  }
  return { added, removed, changed };
}
