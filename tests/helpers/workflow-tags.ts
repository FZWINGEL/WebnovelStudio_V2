export const READINESS = {
  1: "phase-0b-no-authoritative-generate",
  2: "phase-0b-regen-preserves-plan",
  3: "phase-2-independent-character-commit",
  4: "phase-0d-stale-or-unaudited-unapprovable",
  5: "phase-0d-hard-finding-waiver",
  6: "phase-3-l2-status-shape",
  7: "phase-0c-cancel-partial",
  8: "phase-4-segment-replacement",
  9: "phase-0e-proposal-evidence",
  10: "phase-0e-continue-gate",
  11: "phase-4-resume-linked-run",
  12: "phase-0b-revision-history",
  13: "phase-0c-save-creates-revision",
  14: "phase-2-supersede-uncommitted",
  15: "experiment-20-chapter",
  16: "phase-0b-approved-only-export",
  17: "phase-1-immutable-receipt",
  18: "phase-0e-actual-summary-context",
  19: "phase-0b-manual-edit-history",
  20: "phase-0e-thread-crud-proposals",
  21: "phase-0a-ordered-upgrade",
  22: "phase-0b-never-delete-options",
  23: "phase-0a-backup-rollback",
  24: "phase-0b-workspace-shell",
  25: "phase-0c-working-copy-not-revision",
  26: "phase-0c-cancel-wins",
  27: "phase-0c-cli-partial-failure",
  28: "phase-0e-analyzer-unavailable",
  29: "phase-0e-reopen-dirty",
  30: "phase-1-workflow-facets",
} as const;

export type ReadinessTestId = keyof typeof READINESS;

export function readinessName(id: ReadinessTestId): string {
  return `readiness ${id}: ${READINESS[id]}`;
}
