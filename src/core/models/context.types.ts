export interface ContextSourceRecord {
  id: string;
  kind: string;
  included: boolean;
  reason: string;
  dropReason?: string;
  revisionId?: string | null;
  knowledgeScope?: string;
  truncated?: boolean;
  tokenEstimate?: number;
}

export interface FrozenContextReceipt {
  id: string;
  projectId: string;
  chapterId: string;
  planRevisionId: string | null;
  canonRevisionSetHash: string;
  termbaseRevisionSetHash: string;
  sources: ContextSourceRecord[];
  systemMessage: string;
  userMessage: string;
  providerOptions: Record<string, unknown>;
}
