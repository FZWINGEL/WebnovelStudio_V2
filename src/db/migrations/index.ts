import type { MigrationStep } from "../migration.runner.js";
import { persistenceFloorMigration } from "./001-persistence-floor.js";
import { authorityBoundaryMigration } from "./002-authority-boundary.js";
import { draftRunMigration } from "./003-draft-run.js";
import { auditApprovalMigration } from "./004-audit-approval.js";
import { settlementMigration } from "./005-settlement.js";
import { optionModelMigration } from "./006-option-model.js";
import { draftSegmentsMigration } from "./007-draft-segments.js";
import { localFirstRetireMigration } from "./008-local-first-retire.js";

export const MIGRATIONS: MigrationStep[] = [
  persistenceFloorMigration,
  authorityBoundaryMigration,
  draftRunMigration,
  auditApprovalMigration,
  settlementMigration,
  optionModelMigration,
  draftSegmentsMigration,
  localFirstRetireMigration,
];

export function latestMigrationVersion(steps: MigrationStep[] = MIGRATIONS): number {
  return steps.reduce((max, step) => Math.max(max, step.version), 0);
}
