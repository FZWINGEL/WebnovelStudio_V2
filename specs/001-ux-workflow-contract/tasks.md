---

description: "Task list for the WebnovelStudio V2 UX workflow contract"
---

# Tasks: WebnovelStudio V2 UX Workflow Contract

**Status update (2026-09-05):** Checked items record implementation work, not complete product acceptance. The trailing `missing`, `partial`, and `contradicts` labels on convergence tasks describe the original finding that prompted each task. They are historical labels, not current statuses. Use [CURRENT_STATE_REVIEW.md](../../CURRENT_STATE_REVIEW.md) and the current regression tests for validation and remaining gaps.

**Input**: Design documents from `specs/001-ux-workflow-contract/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Required. Every story writes or replaces tagged failing tests in `tests/integration/workflow.test.ts` before implementation. The old mutation-first assertions must be replaced or extended so the cumulative suite proves the new boundaries.

**Execution rule**: Work sequentially through US1 → US5. US6 may begin only after all Phase 0A–0E tests pass. US7 → US10 follow the contract order. Setup and Foundational tasks are prerequisites; they do not hide the Phase 0A migration runner.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the testable implementation surface without changing application behavior.

- [X] T001 Review the existing database bootstrap, repositories, route registration, provider adapters, and old mutation-first assertions against `AGENTS.md`, `UX_WORKFLOW.md`, `src/db/client.ts`, `src/db/schema.sql`, `src/server/app.ts`, and `tests/integration/workflow.test.ts`
- [X] T002 [P] Add isolated temporary SQLite project and cleanup fixtures for workflow tests in `tests/helpers/workflow-fixture.ts`
- [X] T003 [P] Add readiness-test tag constants and cumulative assertion helpers in `tests/helpers/workflow-tags.ts`

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Provide shared types, transaction/error conventions, and route/test seams needed by every story. Phase 0A remains an explicit US1 slice below.

**Checkpoint**: Shared seams are ready; no broad UI work is allowed before US6.

- [X] T004 [P] Define shared workflow facet, reason, run-status, and gate-result schemas in `src/core/models/workflow.types.ts`
- [X] T005 [P] Define inspectable transaction/recovery error types and conflict codes in `src/db/errors.ts`
- [X] T006 [P] Extend the existing provider contract with `AbortSignal` and structured failure metadata in `src/core/providers/types.ts`
- [X] T007 [P] Add the shared JSON error response mapping seam to `src/server/app.ts`

## Phase 3: User Story 1 - Safe persistence floor (Priority: P1) 🎯 MVP

**Goal**: Safely open, upgrade, back up, roll back, and reopen a pre-runner database without losing project data or exposing a partial migration.

**Independent Test**: Readiness tests 21 and 23 pass in isolation against copied temporary SQLite files; the MVP story is complete after its test and type-check gates pass.

### Tests for User Story 1 — write first and make fail

- [X] T008 [US1] Write the tagged failing integration test for readiness test 21, proving ordered `user_version` upgrades preserve pre-runner project data in `tests/integration/workflow.test.ts`
- [X] T009 [US1] Write the tagged failing integration test for readiness test 23, proving backup, rollback, recovery error, and idempotent second startup in `tests/integration/workflow.test.ts`

### Implementation for User Story 1

- [X] T010 [US1] Implement the single ordered transactional migration runner with `PRAGMA user_version` in `src/db/migration.runner.ts`
- [X] T011 [US1] Implement the Phase 0A schema/backfill step and ordered migration metadata in `src/db/migrations/001-persistence-floor.ts`
- [X] T012 [US1] Implement pre-migration SQLite backup creation and visible recovery-error handling in `src/db/migration-backup.ts`
- [X] T013 [US1] Route database startup through the migration runner while preserving existing schema bootstrap behavior in `src/db/client.ts`
- [X] T014 [US1] Run the cumulative Phase 0A test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 21 and 23
- [X] T015 [US1] Run the Phase 0A type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: US1 is the MVP user story; the migration floor is independently safe and verified.

## Phase 4: User Story 2 - Explicit authority boundary (Priority: P2)

**Goal**: Make generation candidate-only, preserve all prior options/revisions, support chapter workspace shells and explicit commits, and enforce approved-only export.

**Independent Test**: Readiness tests 1, 2, 12, 16, 19, 22, and 24 pass with US1 tests still green; no Story Setup or Chapter Desk UI is introduced.

### Tests for User Story 2 — write first and make fail

- [X] T016 [US2] Write the tagged failing integration test for readiness test 1, proving arc, termbase, and chapter-outline generation does not change authority before commit in `tests/integration/workflow.test.ts`
- [X] T017 [US2] Write the tagged failing integration test for readiness test 2, proving chapter regeneration does not overwrite an accepted plan in `tests/integration/workflow.test.ts`
- [X] T018 [US2] Write the tagged failing integration test for readiness test 12, proving every candidate or settlement commit leaves the prior authoritative revision readable in `tests/integration/workflow.test.ts`
- [X] T019 [US2] Write the tagged failing integration test for readiness test 16, proving single and project exports reject or omit unapproved prose without newest-draft fallback in `tests/integration/workflow.test.ts`
- [X] T020 [US2] Write the tagged failing integration test for readiness test 19, proving manual canon/termbase edit and retirement preserve history and never hard-delete authority in `tests/integration/workflow.test.ts`
- [X] T021 [US2] Write the tagged failing integration test for readiness test 22, proving regenerate never deletes options and latest `source_run_id` is the default listing in `tests/integration/workflow.test.ts`
- [X] T022 [US2] Write the tagged failing integration test for readiness test 24, proving a plan-less workspace stores working beats/thread pins and only Commit plan creates a revision in `tests/integration/workflow.test.ts`

### Implementation for User Story 2

- [X] T023 [US2] Implement the Phase 0B authority schema step for source-run grouping, workspace fields, active pointers, and revision seed support in `src/db/migrations/002-authority-boundary.ts`
- [X] T024 [P] [US2] Implement append-only authoritative revision reads/writes and active-pointer queries in `src/db/repositories/revision.repo.ts`
- [X] T025 [P] [US2] Update option persistence to store `source_run_id`, append on regenerate, and list latest/previous runs without destructive clearing in `src/db/repositories/option.repo.ts`
- [X] T026 [P] [US2] Update chapter persistence for plan-less workspace identity, working plan JSON, timestamps, and active/accepted revision pointers in `src/db/repositories/chapter.repo.ts`
- [X] T027 [US2] Implement the shared explicit candidate/authority commit and retirement service in `src/core/commit/authoritative-commit.service.ts`
- [X] T028 [US2] Remove authoritative writes from planning generation paths while returning durable candidates in `src/core/story/premise.generator.ts`, `src/core/outline/arc.planner.ts`, and `src/core/terms/termbase.manager.ts`
- [X] T029 [US2] Route manual canon, termbase, arc, and chapter-plan edits/deletions through revision commits and retirement in `src/server/routes/canon.routes.ts`, `src/server/routes/outline.routes.ts`, and `src/server/routes/project.routes.ts`
- [X] T030 [US2] Remove unapproved-draft fallback and implement approved-only chapter/project export semantics in `src/core/export/markdown.exporter.ts`, `src/core/export/txt.exporter.ts`, `src/server/routes/export.routes.ts`, and `src/server/routes/project.routes.ts`
- [X] T031 [US2] Seed readable authoritative revisions from existing typed rows during the Phase 0B startup migration in `src/db/migrations/002-authority-boundary.ts`
- [X] T032 [US2] Replace old mutation-first workflow assertions with the new cumulative authority assertions in `tests/integration/workflow.test.ts`
- [X] T033 [US2] Run the cumulative Phase 0B test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 1, 2, 12, 16, 19, 22, and 24
- [X] T034 [US2] Run the Phase 0B type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: US2 closes the direct-write and destructive-regenerate boundaries; no broad UI work starts here.

## Phase 5: User Story 3 - Draft and provider-run boundary (Priority: P3)

**Goal**: Separate working prose, immutable draft revisions, runs, receipts, cancellation, and provider failure so partial output cannot be finalized.

**Independent Test**: Readiness tests 7, 13, 25, 26, and 27 pass with all prior tests green against mock and Windows CLI fixtures.

### Tests for User Story 3 — write first and make fail

- [X] T035 [US3] Write the tagged failing integration test for readiness test 7, proving delayed mock cancellation reaches the provider and persists at most a partial candidate in `tests/integration/workflow.test.ts`
- [X] T036 [US3] Write the tagged failing integration test for readiness test 13, proving saved working prose creates an immutable child revision and invalidates its parent audit in `tests/integration/workflow.test.ts`
- [X] T037 [US3] Write the tagged failing integration test for readiness test 25, proving keystrokes/working buffer are not draft revisions and Save creates one immutable row in `tests/integration/workflow.test.ts`
- [X] T038 [US3] Write the tagged failing integration test for readiness test 26, proving cancellation wins when a complete provider response arrives afterward in `tests/integration/workflow.test.ts`
- [X] T039 [US3] Write the tagged failing integration test for readiness test 27, proving CLI non-zero plus stdout is failed/partial and Windows process-tree abort does not finalize a candidate in `tests/integration/workflow.test.ts`

### Implementation for User Story 3

- [X] T040 [US3] Implement the Phase 0C schema step for draft revision, working prose, generation run, and context receipt fields in `src/db/migrations/003-draft-run.ts`
- [X] T041 [P] [US3] Extend draft domain types for immutable parent/origin/content identity and partial state in `src/core/models/draft.types.ts`
- [X] T042 [US3] Implement working-prose persistence and immutable child draft revision queries in `src/db/repositories/chapter.repo.ts` and `src/db/repositories/draft.repo.ts`
- [X] T043 [P] [US3] Implement durable generation-run creation, status updates, cancellation timestamps, orphan sweep, and receipt links in `src/db/repositories/run.repo.ts`
- [X] T044 [US3] Implement minimal immutable context receipt creation from structured application-authored sources in `src/core/context/context.compiler.ts` and `src/core/models/context.types.ts`
- [X] T045 [US3] Implement the draft revision service so generation, hand edit, and partial output create the correct immutable origin/parent state in `src/core/draft/draft-revision.service.ts`
- [X] T046 [US3] Thread `AbortSignal` through existing HTTP provider adapters and preserve structured non-zero failures in `src/core/providers/openai.provider.ts`, `src/core/providers/anthropic.provider.ts`, `src/core/providers/gemini.provider.ts`, and `src/core/providers/local.provider.ts`
- [X] T047 [US3] Implement Windows CLI child/process-tree abort and non-zero-with-stdout failure classification in `src/core/providers/cli/cli.base.ts` and `src/core/providers/cli/*.ts`
- [X] T048 [US3] Add run-controller registration, Stop handling, and cancellation-wins finalization to `src/server/sse.ts` and `src/server/routes/draft.routes.ts`
- [X] T049 [US3] Reject partial, failed, and cancelled draft revisions from downstream approval in `src/core/draft/draft-revision.service.ts`
- [X] T050 [US3] Replace old generation persistence assertions with the cumulative draft/run boundary assertions in `tests/integration/workflow.test.ts`
- [X] T051 [US3] Run the cumulative Phase 0C test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 7, 13, 25, 26, and 27
- [X] T052 [US3] Run the Phase 0C type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: US3 makes run cancellation and draft identity honest; no failed or cancelled output can be approved.

## Phase 6: User Story 4 - Audit and approval gate (Priority: P4)

**Goal**: Persist exact-input L1 evidence, waivers, distinct L2 status, and atomic approval for one current immutable draft revision.

**Independent Test**: Readiness tests 4 and 5 pass with stale, unaudited, edited, changed-input, hard-finding, and waived cases while all 0A–0C tests remain green.

### Tests for User Story 4 — write first and make fail

- [X] T053 [US4] Write the tagged failing integration test for readiness test 4, proving unaudited, edited, or stale-input drafts cannot be approved in `tests/integration/workflow.test.ts`
- [X] T054 [US4] Write the tagged failing integration test for readiness test 5, proving a hard L1 finding requires correction or a reasoned waiver in `tests/integration/workflow.test.ts`

### Implementation for User Story 4

- [X] T055 [US4] Implement the Phase 0D audit schema step for audit runs, findings, and finding waivers in `src/db/migrations/004-audit-approval.ts`
- [X] T056 [P] [US4] Define layered audit result, finding, waiver, and distinct L2 status types in `src/core/models/audit.types.ts`
- [X] T057 [P] [US4] Implement audit-run, finding, and waiver persistence bound to draft/input fingerprints in `src/db/repositories/audit.repo.ts`
- [X] T058 [US4] Persist deterministic L1 findings and stale-input fingerprints through the existing auditor in `src/core/audit/deterministic.auditor.ts`
- [X] T059 [US4] Implement atomic `approveDraft(draftId, expectedRevision, waiverIds)` checks and approved-draft pointer mutation in `src/core/audit/approval.service.ts`
- [X] T060 [US4] Expose audit and approval responses with clean stale/blocker/waiver errors in `src/server/routes/draft.routes.ts`
- [X] T061 [US4] Run the cumulative Phase 0D test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 4 and 5
- [X] T062 [US4] Run the Phase 0D type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: US4 proves that approval is exact-revision, current-input, L1-gated, and waiver-explicit.

## Phase 7: User Story 5 - Settlement and continuation gate (Priority: P5)

**Goal**: Persist evidence-bearing settlement proposals and accepted actual summaries, support manual analyzer fallback, and make Continue continuity-safe.

**Independent Test**: Readiness tests 9, 10, 18, 20, 28, and 29 pass with analyzer success/outage, manual additions, critical decisions, thread CRUD, accepted actual summaries, and reopen cases; all 0A–0D tests remain green.

### Tests for User Story 5 — write first and make fail

- [X] T063 [US5] Write the tagged failing integration test for readiness test 9, proving canon/thread proposals carry source draft, quoted evidence, and decision status in `tests/integration/workflow.test.ts`
- [X] T064 [US5] Write the tagged failing integration test for readiness test 10, proving pending/deferred critical proposals or missing actual summary block Continue and summary rejection does not pass the gate in `tests/integration/workflow.test.ts`
- [X] T065 [US5] Write the tagged failing integration test for readiness test 18, proving the next context compiler uses accepted actual summary rather than planned outline summary in `tests/integration/workflow.test.ts`
- [X] T066 [US5] Write the tagged failing integration test for readiness test 20, proving thread CRUD, plan thread references, and emitted `thread_status` proposals work in `tests/integration/workflow.test.ts`
- [X] T067 [US5] Write the tagged failing integration test for readiness test 28, proving analyzer outage permits manual settlement but critical evidenced rejection requires a decision note in `tests/integration/workflow.test.ts`
- [X] T068 [US5] Write the tagged failing integration test for readiness test 29, proving reopen marks later continuity at risk without auto-unapproving prose and blocks new Continue in `tests/integration/workflow.test.ts`

### Implementation for User Story 5

- [X] T069 [US5] Implement the Phase 0E schema step for settlement runs, proposals, actual summaries, and continuity dirtiness in `src/db/migrations/005-settlement.ts`
- [X] T070 [P] [US5] Add supported plot-thread origination/status persistence and route handlers in `src/db/repositories/plot.repo.ts` and `src/server/routes/plot.routes.ts`
- [X] T071 [P] [US5] Define settlement proposal/run schemas, criticality, decisions, evidence, and analyzer statuses in `src/core/models/settlement.types.ts`
- [X] T072 [US5] Implement settlement run/proposal persistence, decision validation, and individual accept/edit/reject/manual-add operations in `src/db/repositories/settlement.repo.ts`
- [X] T073 [US5] Implement `SettlementAnalyzer` for canon and thread proposals with quoted evidence in `src/core/sync/settlement.analyzer.ts`
- [X] T074 [US5] Implement `SettlementService` and accepted-summary commit flow with manual completion on analyzer unavailable/failed in `src/core/sync/settlement.service.ts`
- [X] T075 [US5] Persist working-plan thread ids during chapter-plan commit and read accepted summaries in `src/core/commit/authoritative-commit.service.ts` and `src/core/context/context.compiler.ts`
- [X] T076 [US5] Implement Continue, reopen, dirty-range reconciliation, and continuity warning/block responses in `src/core/story/continuation.service.ts` and `src/server/routes/outline.routes.ts`
- [X] T077 [US5] Run the cumulative Phase 0E test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 9, 10, 18, 20, 28, and 29
- [X] T078 [US5] Run the Phase 0E type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: Phase 0A–0E are complete only when all tagged tests pass. Broad UI work may now begin at US6.

## Phase 8: User Story 6 - Chapter Desk vertical slice (Priority: P6)

**Goal**: Deliver one complete mock-provider Chapter Desk loop with plan, frozen receipt, draft, revision, L1, approval, settlement, Continue, and facet state.

**Independent Test**: Readiness tests 17 and 30 pass over a one-project fixture without manually typing a generation prompt; all Phase 0 tests remain green.

### Tests for User Story 6 — write first and make fail

- [X] T079 [US6] Write the tagged failing integration test for readiness test 17, proving context receipts are immutable, expose application-authored messages/options and included/dropped sources, and remain attributable to run history in `tests/integration/workflow.test.ts`
- [X] T080 [US6] Write the tagged failing integration test for readiness test 30, proving `GET /chapters/:id/workflow-state` returns orthogonal facets in `tests/integration/workflow.test.ts`

### Implementation for User Story 6

- [X] T081 [P] [US6] Implement Chapter Desk orchestration for Plan → Write → Finalize over the mock provider in `src/core/chapter/chapter-desk.service.ts`
- [X] T082 [P] [US6] Implement facet derivation and structured workflow reasons in `src/core/chapter/workflow-state.service.ts`
- [X] T083 [US6] Expose `GET /chapters/:id/workflow-state` and Chapter Desk actions through `src/server/routes/chapter.routes.ts` and `src/server/app.ts`
- [X] T084 [US6] Implement the first Chapter Desk UI with beats above prose, visible Stop, receipt/audit/Canon/Threads evidence tabs, and accessible status text in `src/ui/chapterDesk/ChapterDesk.ts` and `src/ui/chapterDesk/ChapterDesk.css`
- [X] T085 [US6] Add the Chapter Desk React twin and keep behavior aligned with the vanilla playground surface in `src/ui/chapterDesk/ChapterDesk.react.tsx`
- [X] T086 [US6] Run the cumulative Chapter Desk test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 17 and 30
- [X] T087 [US6] Run the Chapter Desk type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: The smallest usable authoring loop works against the mock provider; Story Setup remains deferred.

## Phase 9: User Story 7 - Option model and Story Setup boards (Priority: P7)

**Goal**: Add richer candidate status/lineage/comparison semantics and then expose the repeated Story Setup option-board interaction.

**Independent Test**: Readiness tests 3 and 14 pass with independent same-batch character commits and correct regenerate superseding; all earlier tests remain green.

### Tests for User Story 7 — write first and make fail

- [X] T088 [US7] Write the tagged failing integration test for readiness test 3, proving character candidates from one batch can be committed independently in `tests/integration/workflow.test.ts`
- [X] T089 [US7] Write the tagged failing integration test for readiness test 14, proving committed options remain and only active uncommitted options become superseded in `tests/integration/workflow.test.ts`

### Implementation for User Story 7

- [X] T090 [US7] Implement the Phase 2 option-model schema step for status, parent lineage, commit time, and comparison metadata in `src/db/migrations/006-option-model.ts`
- [X] T091 [US7] Implement non-exclusive option commits, supersede-on-regenerate, parent lineage, and field-level comparison reads in `src/db/repositories/option.repo.ts` and `src/core/option/option.service.ts`
- [X] T092 [US7] Implement premise, character, world, term, arc, thread, and chapter planning board routes on the candidate-only option service in `src/server/routes/project.routes.ts`, `src/server/routes/canon.routes.ts`, and `src/server/routes/outline.routes.ts`
- [X] T093 [US7] Implement Story Setup option boards with edit, merge preview, independent commit, regenerate, and Previous runs disclosure in `src/ui/storySetup/StorySetup.ts` and `src/ui/storySetup/StorySetup.css`
- [X] T094 [US7] Keep the Story Setup React twin aligned with the board interaction contract in `src/ui/storySetup/StorySetup.react.tsx`
- [X] T095 [US7] Run the cumulative option-model and Story Setup test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 3 and 14
- [X] T096 [US7] Run the Story Setup type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: Story Setup is safe because all of its generation stages now have candidate/commit semantics.

## Phase 10: User Story 8 - Evidence, L2, and Review Ledger (Priority: P8)

**Goal**: Make L2 advisory/evidence-bearing and expose deferrable proposals, quality debt, and run history in the Review Ledger.

**Independent Test**: Readiness test 6 passes for skipped, successful, issue-bearing, unavailable, and failed L2 outcomes; all earlier tests remain green.

### Tests for User Story 8 — write first and make fail

- [X] T097 [US8] Write the tagged failing integration test for readiness test 6, proving L2 skip is `not_run`, parse/provider failure is `unavailable` or `failed`, and neither is `passed` in `tests/integration/workflow.test.ts`

### Implementation for User Story 8

- [X] T098 [US8] Implement live L2 provider/parse result mapping and evidence-bearing findings in `src/core/audit/llm.auditor.ts` and `src/core/models/audit.types.ts`
- [X] T099 [US8] Extend context receipt source records with knowledge scope, truncation, drop reasons, and receipt diff reads in `src/core/context/context.compiler.ts` and `src/core/context/context.receipt.ts`
- [X] T100 [US8] Implement Review Ledger queries for deferrable proposals, quality debt, waivers, and read-only run history in `src/core/review/review-ledger.service.ts` and `src/server/routes/review.routes.ts`
- [X] T101 [US8] Implement the Review Ledger UI with individual proposal decisions, evidence, debt reasons, L2 status, and run history in `src/ui/reviewLedger/ReviewLedger.ts` and `src/ui/reviewLedger/ReviewLedger.css`
- [X] T102 [US8] Run the cumulative evidence/L2 test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tag 6
- [X] T103 [US8] Run the Review Ledger type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: Evidence and quality debt are visible; L2 never weakens the deterministic approval boundary.

## Phase 11: User Story 9 - Segmented drafting and recovery (Priority: P9)

**Goal**: Add beat-linked segment replacement and explicit interrupted-run Resume without mutating the rest of a draft or silently changing context.

**Independent Test**: Readiness tests 8 and 11 pass with unchanged non-selected segments, stale prior audit, orphan interruption, and one linked non-started Resume run.

### Tests for User Story 9 — write first and make fail

- [X] T104 [US9] Write the tagged failing integration test for readiness test 8, proving selected-segment replacement creates a new draft and invalidates the old audit in `tests/integration/workflow.test.ts`
- [X] T105 [US9] Write the tagged failing integration test for readiness test 11, proving restart interrupts an orphan and Resume creates one linked replacement run without auto-start in `tests/integration/workflow.test.ts`

### Implementation for User Story 9

- [X] T106 [US9] Implement the Phase 4 draft-segment schema step in `src/db/migrations/007-draft-segments.ts`
- [X] T107 [P] [US9] Implement beat-linked segment persistence and parent-segment queries in `src/db/repositories/segment.repo.ts`
- [X] T108 [P] [US9] Define segment/replacement lineage types and assembled-draft validation in `src/core/models/segment.types.ts`
- [X] T109 [US9] Implement segment replacement candidates, focused context, assembled child drafts, and audit invalidation in `src/core/draft/segment.service.ts` and `src/core/draft/revision.engine.ts`
- [X] T110 [US9] Implement explicit Resume from frozen request/receipt and linked run history in `src/core/draft/resume.service.ts` and `src/server/routes/review.routes.ts`
- [X] T111 [US9] Extend the Chapter Desk UI with segment-level replacement and read-only interrupted-run actions in `src/ui/chapterDesk/ChapterDesk.ts` and `src/ui/chapterDesk/ChapterDesk.react.tsx`
- [X] T112 [US9] Run the cumulative segmented-drafting and recovery test gate with `npm test`, including `tests/integration/workflow.test.ts` readiness tags 8 and 11
- [X] T113 [US9] Run the segmented-drafting type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: Segment replacement and Resume are explicit candidate/replacement operations, not in-place mutation or fake stream continuation.

## Phase 12: User Story 10 - Reader, export, keyboard, and workflow polish (Priority: P10)

**Goal**: Deliver the approved continuous reader/export experience, safe workflow keyboard grammar, and the deterministic 20-chapter mock experiment.

**Independent Test**: Readiness test 15 and the phase-5 approved-only Reader/export/keyboard acceptance scenarios pass while all prior tests remain green.

### Tests for User Story 10 — write first and make fail

- [X] T114 [US10] Write the tagged failing integration/experiment test for readiness test 15, proving a deterministic 20-chapter mock run preserves order, approved revisions, actual summaries, threads, candidate rows, and canon history in `tests/integration/workflow.test.ts`

### Implementation for User Story 10

- [X] T115 [P] [US10] Implement approved-only Reader queries and continuous chapter navigation in `src/core/export/reader.service.ts`
- [X] T116 [P] [US10] Implement safe candidate-focus, explicit-commit, regenerate, overlay, Stop, and command-palette keyboard grammar in `src/ui/workflowKeyboard.ts`
- [X] T117 [US10] Implement Reader/export UI with approved-only display, omitted-chapter reporting, jump-to-edit, and responsive reading state in `src/ui/reader/Reader.ts` and `src/ui/reader/Reader.css`
- [X] T118 [US10] Add the deterministic 20-chapter mock fixture and preserve-history assertions used by the experiment in `tests/helpers/twenty-chapter-fixture.ts` and `tests/integration/workflow.test.ts`
- [X] T119 [US10] Wire Reader/export and keyboard polish into the existing server/UI entry points without adding a second manuscript copy in `src/server/routes/export.routes.ts` and `src/server/app.ts`
- [X] T120 [US10] Run the final cumulative workflow and 20-chapter experiment gate with `npm test` over `tests/integration/workflow.test.ts`
- [X] T121 [US10] Run the final type gate with `npx tsc --noEmit` over `src/` and `tests/`

**Checkpoint**: The manual loop remains approved-only and explicit; optional automation is not considered until the 20-chapter mock experiment is proven.

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 is orientation; T002–T003 can run in parallel. No application behavior is changed.
- **Foundational (Phase 2)**: T004–T007 can run in parallel after orientation and block all user stories.
- **US1 / Phase 0A**: T008–T009 failing tests precede T010–T013 implementation; T014–T015 are the MVP slice gates.
- **US2 / Phase 0B**: Depends on US1 gates. Tests T016–T022 precede implementation T023–T032; T033–T034 gate completion.
- **US3 / Phase 0C**: Depends on US2 gates. Tests T035–T039 precede implementation T040–T050; T051–T052 gate completion.
- **US4 / Phase 0D**: Depends on US3 gates. Tests T053–T054 precede implementation T055–T060; T061–T062 gate completion.
- **US5 / Phase 0E**: Depends on US4 gates. Tests T063–T068 precede implementation T069–T076; T077–T078 gate completion.
- **US6 / Phase 1 Chapter Desk**: Depends on all US1–US5 gates. Tests T079–T080 precede implementation T081–T085; T086–T087 gate completion.
- **US7 / Phase 2**: Depends on US6 and all earlier gates. Tests T088–T089 precede implementation T090–T094; T095–T096 gate completion.
- **US8 / Phase 3**: Depends on US7 and all earlier gates. Test T097 precedes implementation T098–T101; T102–T103 gate completion.
- **US9 / Phase 4**: Depends on US8 and all earlier gates. Tests T104–T105 precede implementation T106–T111; T112–T113 gate completion.
- **US10 / Phase 5**: Depends on US9 and all earlier gates. Test T114 precedes implementation T115–T119; T120–T121 are final gates.

### User Story Dependencies

- **US1 (P1)**: Depends only on Setup and Foundational; MVP user story.
- **US2 (P2)**: Depends on US1’s migration runner and preserves its tests.
- **US3 (P3)**: Depends on US2’s workspace/revision boundary.
- **US4 (P4)**: Depends on US3’s immutable draft identity.
- **US5 (P5)**: Depends on US4’s approval gate.
- **US6 (P6)**: Depends on all Phase 0A–0E tests; first story allowed to add broad writing UI.
- **US7–US10**: Follow the ordered Phase 2–5 contract and retain all earlier tests.

## Parallel opportunities

Concrete task groups that can run together because each member has different file ownership and no dependency on an incomplete member:

- **Setup**: T002, T003
- **Foundational seams**: T004, T005, T006, T007
- **US2 repositories after T023**: T024, T025, T026
- **US3 independent model/run persistence after T040**: T041, T043
- **US4 audit types/repository after T055**: T056, T057
- **US5 thread persistence and settlement types after T069**: T070, T071
- **US6 Chapter Desk services after Phase 0 gates**: T081, T082
- **US9 segment persistence/types after T106**: T107, T108
- **US10 independent reader service and keyboard grammar after T114**: T115, T116

Tasks that edit `tests/integration/workflow.test.ts` are intentionally sequential within each story; they are not marked `[P]` even when their scenarios are logically independent.

## Test coverage matrix

| Readiness test | Story | Test task |
|---:|---|---|
| 1 | US2 | T016 |
| 2 | US2 | T017 |
| 3 | US7 | T088 |
| 4 | US4 | T053 |
| 5 | US4 | T054 |
| 6 | US8 | T097 |
| 7 | US3 | T035 |
| 8 | US9 | T104 |
| 9 | US5 | T063 |
| 10 | US5 | T064 |
| 11 | US9 | T105 |
| 12 | US2 | T018 |
| 13 | US3 | T036 |
| 14 | US7 | T089 |
| 15 | US10 | T114 |
| 16 | US2 | T019 |
| 17 | US6 | T079 |
| 18 | US5 | T065 |
| 19 | US2 | T020 |
| 20 | US5 | T066 |
| 21 | US1 | T008 |
| 22 | US2 | T021 |
| 23 | US1 | T009 |
| 24 | US2 | T022 |
| 25 | US3 | T037 |
| 26 | US3 | T038 |
| 27 | US3 | T039 |
| 28 | US5 | T067 |
| 29 | US5 | T068 |
| 30 | US6 | T080 |

## Implementation Strategy

### MVP first — US1 only

1. Complete Setup and Foundational prerequisites.
2. Write and fail T008–T009.
3. Implement T010–T013.
4. Run T014–T015 and stop for independent MVP validation.

The MVP is **US1 only** as a user story. US2–US5 are required before any broad writing UI and are delivered incrementally afterward.

### Incremental delivery

1. US1: persistence safety.
2. US2: authority/history/export safety.
3. US3: draft/run/abort honesty.
4. US4: audit/approval gate.
5. US5: settlement/continuation gate.
6. US6: one complete Chapter Desk loop.
7. US7: option boards.
8. US8: evidence/L2/Review Ledger.
9. US9: segmented drafting/Resume.
10. US10: Reader/export/keyboard polish and experiment.

At each checkpoint, retain all earlier tests and run the full `npm test` plus `npx tsc --noEmit` gates.

## Phase 13: Convergence

**Purpose**: Close remaining Phase 1–5 product-surface gaps. Backend contract tasks T001–T121 stay complete; these items make the scaffolds usable in the browser.

- [X] T122 Implement a shared studio shell with project rail, mock-provider demo fixture, and reachable Setup / Desk / Review / Reader / Playground navigation without hand-crafted UUIDs per FR-014, US6/AC3, UX_WORKFLOW §2 (`src/ui/studioPage.ts`, `src/ui/studio/studioShell.ts`, `src/core/studio/demo-project.service.ts`) (missing)
- [X] T123 Mount the model picker and traits controls top-right on every studio surface, including `/`, per UX_WORKFLOW §2 (`src/ui/studio/studioShell.ts`, `src/ui/modelPicker/`) (missing)
- [X] T124 Pass the registered run `AbortSignal` through `POST /chapters/:id/desk/write` so visible Stop aborts the provider request per FR-005 (`src/server/routes/chapter.routes.ts`) (contradicts)
- [X] T125 Complete the Chapter Desk Plan → Write → Finalize loop with spine, beats-above-prose, beat candidates via `generation_options`, Commit plan, frozen receipt, workflow-state facets, L1, approve, settlement, Continue, and real Stop per FR-014, US6, UX_WORKFLOW §4–§5 (`src/ui/chapterDesk/ChapterDesk.ts`, `src/ui/chapterDesk/ChapterDesk.css`, `src/core/chapter/chapter-desk.service.ts`) (partial)
- [X] T126 Keep the Chapter Desk React twin aligned with the vanilla Desk loop per US6 (`src/ui/chapterDesk/ChapterDesk.react.tsx`) (partial)
- [X] T127 Implement Story Setup option boards for premise, characters, world, termbase, arcs, and plot threads with generate/inspect/edit/commit, regenerate-never-deletes, and independent character commits per FR-015, US7, UX_WORKFLOW §3 (`src/ui/storySetup/StorySetup.ts`, `src/ui/storySetup/StorySetup.css`, `src/core/option/option.service.ts`) (partial)
- [X] T128 Keep the Story Setup React twin aligned with the board contract per US7 (`src/ui/storySetup/StorySetup.react.tsx`) (partial)
- [X] T129 Implement the Review Ledger UI for deferrable proposals, quality debt, run history, and L2 `not_run`/`unavailable`/`failed` never shown as passed per FR-016, US8, UX_WORKFLOW §6 (`src/ui/reviewLedger/ReviewLedger.ts`, `src/ui/reviewLedger/ReviewLedger.css`, `src/core/review/review-ledger.service.ts`) (partial)
- [X] T130 Keep the Review Ledger React twin aligned with the ledger contract per US8 (`src/ui/reviewLedger/ReviewLedger.react.tsx`) (partial)
- [X] T131 Wire beat-segment replacement and Resume-as-linked-run into the Chapter Desk without auto-starting the replacement run per FR-017, US9 (`src/ui/chapterDesk/ChapterDesk.ts`, `src/ui/chapterDesk/ChapterDesk.react.tsx`) (partial)
- [X] T132 Correct workflow keyboard grammar to arrow/`Alt+1–9` focus, `Ctrl/⌘+Enter` commit, `Alt+R` regenerate, `Esc` overlay-only, and visible Stop abort per FR-018, US10/AC2, UX_WORKFLOW §12 (`src/ui/workflowKeyboard.ts`) (contradicts)
- [X] T133 Implement Reader/export approved-only polish, command palette, and layout persistence as specified per FR-018, US10, UX_WORKFLOW §7 (`src/ui/reader/Reader.ts`, `src/ui/reader/Reader.css`, `src/ui/studio/studioShell.ts`) (partial)
- [X] T134 Keep the Reader React twin aligned with the Reader/export surface per US10 (`src/ui/reader/Reader.tsx`) (partial)
- [X] T135 Run the cumulative test gate with `npm test` over `src/` and `tests/`
- [X] T136 Run the type gate with `npx tsc --noEmit` over `src/` and `tests/`

## Phase 14: Convergence

**Purpose**: Close remaining daily-loop product-surface gaps after the beat-id/loading-UX fix. Do not redo Phases 0A–0E.

- [X] T137 Confirm Generate beat candidates no longer Zod-fails in the Chapter Desk browser loop after hard-refresh; fix only if still broken per FR-014, US6 (`src/core/outline/beat.generator.ts`, `src/ui/chapterDesk/ChapterDesk.ts`) (partial)
- [X] T138 Surface L1 findings with quoted span, severity, Repair, and reasoned waiver on the Chapter Desk Audit tab, and pass waiver ids on approve per FR-004, FR-007, UX_WORKFLOW §5 (`src/ui/chapterDesk/ChapterDesk.ts`, `src/ui/chapterDesk/ChapterDesk.react.tsx`, `src/core/chapter/chapter-desk.service.ts`) (partial)
- [X] T139 Implement one bounded Repair offer per draft that writes a candidate revision with origin `repair` rather than in-place overwrite per FR-004, UX_WORKFLOW §5 (`src/core/audit/repair.service.ts`, `src/server/routes/draft.routes.ts`) (missing)
- [X] T140 Replace Story Setup JSON-only cards with field-level comparison and merge preview showing which parent contributed each field per FR-015, US7, UX_WORKFLOW §3 (`src/ui/storySetup/StorySetup.ts`, `src/ui/storySetup/StorySetup.react.tsx`) (partial)
- [X] T141 Show spine overdue, pinned/current, due-soon, and recently resolved thread widgets per UX_WORKFLOW §4 (`src/core/chapter/spine-threads.ts`, `src/ui/chapterDesk/ChapterDesk.ts`, `src/ui/chapterDesk/ChapterDesk.react.tsx`) (missing)
- [X] T142 Make Reader a continuous approved-prose scroll with jump-to-edit and derived export actions per FR-018, US10, UX_WORKFLOW §7 (`src/ui/reader/Reader.ts`, `src/ui/reader/Reader.tsx`, `src/ui/reader/Reader.css`) (partial)
- [X] T143 Keep Generating… feedback on every LLM action including Repair, and keep vanilla/React twins aligned per US6, US7, US10 (`src/ui/chapterDesk/`, `src/ui/storySetup/`, `src/ui/reader/`) (partial)
- [X] T144 Run the cumulative test gate with `npm test` over `src/` and `tests/`
- [X] T145 Run the type gate with `npx tsc --noEmit` over `src/` and `tests/`

## Phase 15: Convergence

**Purpose**: Close remaining daily-loop product and L1/compiler/local-first gaps listed after Phase 14. Do not redo Phases 0A–0E. Do not implement autopilot.

- [X] T146 [P] Write unit tests for L1 beat coverage, thread-deadline, structured dead-character, and possession blockers in `tests/unit/audit.test.ts` per FR-004, UX_WORKFLOW §5 (`missing`)
- [X] T147 Implement full L1 (beat coverage, thread deadlines, unambiguous dead-character and possession blockers; keep locked-term blockers and configurable cliché warnings) plus CJK/grapheme length units from `projects.target_language` in `src/core/audit/deterministic.auditor.ts` and `src/core/audit/length.units.ts` per FR-004, UX_WORKFLOW §3.3/§5 (`missing`)
- [X] T148 [P] Write unit tests that secrets stay out of writer prompts, termbase is chapter-relevant only, empty `active_canon_ids` does not silently fall back to the first five entities, and xianxia Prose Rhythm is not a universal injection in `tests/unit/context.test.ts` per FR-003, UX_WORKFLOW §10 (`contradicts`)
- [X] T149 Fix the context compiler: omit secrets from writer prompts, include chapter-relevant terms only, lift Prose Rhythm into register rules, and omit/drop entities when `active_canon_ids` is empty in `src/core/context/context.compiler.ts` and `src/core/terms/register.rules.ts` per FR-003, UX_WORKFLOW §10 (`contradicts`)
- [X] T150 Emit SSE `delta` with `token` alias plus `started`/`progress`/`warning`/`cancelled` events in `src/server/sse.ts` and `src/server/routes/draft.routes.ts` per UX_WORKFLOW §10 (`partial`)
- [X] T151 Retire leftover hard-delete of authoritative chapter rows (retire pointer instead) in `src/db/repositories/chapter.repo.ts`, `src/server/routes/outline.routes.ts`, and `src/db/migrations/008-local-first-retire.ts` per FR-010 (`contradicts`)
- [X] T152 Retire old mutation-write `sync-canon`, ungated `apply-proposal`, and combined `/drafts/:id/audit` routes; update leftover old-pipeline tests in `src/server/routes/draft.routes.ts` and `tests/integration/workflow.test.ts` per FR-001, FR-013 (`contradicts`)
- [X] T153 Wire debounced autosave of working plan/prose with Saving / Saved / Save failed (not a revision per keystroke) via `PUT` working-plan / working-prose in `src/ui/chapterDesk/ChapterDesk.ts` and `src/ui/chapterDesk/ChapterDesk.react.tsx` per FR-011, UX_WORKFLOW §4/§9 (`missing`)
- [X] T154 Add hand-edit beats on Chapter Desk and pin threads from the spine into `working_plan_json` in `src/ui/chapterDesk/ChapterDesk.ts` and `src/ui/chapterDesk/ChapterDesk.react.tsx` per UX_WORKFLOW §4 (`missing`)
- [X] T155 Add Desk Run L2, sticky gate-driven primary action (Commit plan → Generate draft → Run L1 → Approve → Settle → Continue), richer Context receipts, and Audit click-to-highlight prose in `src/core/chapter/workflow-state.service.ts`, `src/ui/chapterDesk/ChapterDesk.ts`, and `src/ui/chapterDesk/ChapterDesk.react.tsx` per FR-014, UX_WORKFLOW §4–§5 (`partial`)
- [X] T156 Wire settlement UI for Reopen chapter, edit-and-accept proposal, and add-missing proposal in `src/core/sync/settlement.service.ts`, `src/ui/chapterDesk/ChapterDesk.ts`, and `src/ui/chapterDesk/ChapterDesk.react.tsx` per FR-013 (`missing`)
- [X] T157 Bind Story Setup exit checklist to live project state (active bible, ≥1 protagonist, progression model when needed, reviewed terminology, arc 1) with early Chapter Desk warnings rather than a hard block in `src/core/story/setup-checklist.ts`, `src/ui/storySetup/StorySetup.ts`, and `src/ui/storySetup/StorySetup.react.tsx` per FR-015, UX_WORKFLOW §3.3 (`partial`)
- [X] T158 Show the DB path on the desk and add manual project backup/restore as a simple file copy/upload in `src/server/routes/studio.routes.ts`, `src/ui/chapterDesk/ChapterDesk.ts`, and `src/ui/studio/studioShell.ts` per UX_WORKFLOW §9 (`missing`)
- [X] T159 Run the cumulative test gate with `npm test` over `src/` and `tests/`
- [X] T160 Run the type gate with `npx tsc --noEmit` over `src/` and `tests/`
