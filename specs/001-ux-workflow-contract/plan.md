# Implementation Plan: WebnovelStudio V2 UX Workflow Contract

**Branch**: `001-ux-workflow-contract` | **Date**: 2026-08-17 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-ux-workflow-contract/spec.md`

**Status update (2026-09-05):** This is the historical implementation plan. Its pre-implementation descriptions and phase sequencing record the original design. Current source, tests, and [CURRENT_STATE_REVIEW.md](../../CURRENT_STATE_REVIEW.md) establish what is implemented and verified; the plan's original PASS labels are design checks, not current acceptance results.

## Summary

Bring the approved `UX_WORKFLOW.md` contract into the existing WebnovelStudio V2 application as ten independently testable, cumulative slices. The plan starts with an ordered SQLite persistence floor, then closes candidate/authority, draft/run, audit/approval, and settlement/continuation boundaries. Only after those five slices pass does it add the Chapter Desk, Story Setup boards, evidence/L2 ledger, segmented recovery, and Reader/export polish. Every slice is mock-provider-first, TDD-led, and ends with the repository’s required test and type-check commands.

The implementation extends the existing database, core, provider, server, and integration-test paths. It does not add a second stack, provider framework, workflow state machine, migration framework, event log, queue, UI surface before Phase 1, or application source in this planning run.

## Technical Context

**Language/Version**: Node.js with TypeScript, existing project module mode (`"type": "module"`)

**Primary Dependencies**: Existing Express server, `node:sqlite`, Zod validation, Vitest, and the existing `ModelProvider` adapters including the deterministic mock provider

**Storage**: Local SQLite database in `src/db/schema.sql` and the existing database client; readable JSON fields for working copies, context receipts, provider options, and proposal payloads; pre-migration SQLite backups

**Testing**: `npm test` (Vitest) and `npx tsc --noEmit`; tagged integration coverage in `tests/integration/workflow.test.ts`, with focused unit tests where a boundary is easier to isolate

**Target Platform**: Local-first Windows desktop/server runtime with browser clients; CLI cancellation must include Windows child-process-tree behavior

**Project Type**: Single TypeScript web service with domain modules and future browser surfaces

**Performance Goals**: Local workflow actions should remain interactive; migration startup should apply each pending step once; generation remains provider-bound and is not given a false token-stream or throughput promise

**Constraints**: Radical simplicity; single-user/local-first; mock-first and offline-testable; no Effect, outboxes, intent state machines, lease/recovery machinery, hash chains, desktop wrapper, provider keys in the browser, manuscript text in default logs, or broad UI before US6; failed/cancelled output is never approvable; no destructive overwrite

**Scale/Scope**: One project/workspace at a time for the initial contract; ten implementation slices; whole-chapter drafting in Phase 1; segmented drafting only in Phase 4; optional automation only after the 20-chapter mock experiment

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Result |
|---|---|---|
| I. Radical Simplicity | Use the smallest inspectable mechanisms; no new orchestration or migration framework | PASS — one ordered runner, append-only revisions, plain services/transactions, and a status column are sufficient |
| II. Choice-First Authority | Generation creates candidates; explicit commits alone update authoritative state | PASS — authority, candidate, audit, and settlement contracts are separated before UI work |
| III. Mock-First, Inspectable, Fail-Soft | Every slice works without live keys/CLIs and persists readable state | PASS — all story tests use fixtures/mock paths; provider failures are durable and retryable |
| IV. Backend-First and UI-Agnostic | Domain and HTTP contracts precede broad UI | PASS — US1–US5 contain no UI tasks; Chapter Desk begins at US6 |
| V. Honest Documentation | Planned behavior is not described as shipped | PASS — artifacts link to `UX_WORKFLOW.md` and mark the current tree as pre-implementation |
| Documentation authority | AGENTS.md > UX_WORKFLOW.md > source/tests > README.md > SPEC.md | PASS — the plan uses `AGENTS.md` for engineering constraints and `UX_WORKFLOW.md` for workflow semantics |

**Post-design re-check**: PASS. The data model and contracts retain only structures required by a named invariant/readiness test, keep later-phase entities deferred where the contract says so, and do not introduce a complexity exception.

## Project Structure

### Documentation (this feature)

```text
specs/001-ux-workflow-contract/
├── spec.md
├── checklists/requirements.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-api.md
│   ├── workflow-state.md
│   └── workflow-boundaries.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── db/
│   ├── client.ts
│   ├── schema.sql
│   ├── migrations/
│   └── repositories/
├── core/
│   ├── models/
│   ├── providers/
│   │   └── cli/
│   ├── story/
│   ├── canon/
│   ├── terms/
│   ├── outline/
│   ├── context/
│   ├── draft/
│   ├── audit/
│   ├── sync/
│   └── export/
├── server/
│   └── routes/
└── ui/
    ├── modelPicker/
    ├── chapterDesk/       # begins at US6
    ├── storySetup/        # begins at US7
    ├── reviewLedger/      # begins at US8
    └── reader/             # begins at US10

tests/
├── integration/
│   └── workflow.test.ts   # cumulative tagged readiness suite
├── unit/
└── helpers/
```

**Structure Decision**: Extend the existing single project. Database migrations and workflow persistence live under `src/db`; domain rules remain in the existing `src/core` modules; Express contracts remain under `src/server/routes`; the cumulative contract suite remains in `tests/integration/workflow.test.ts`. New UI directories are phase-gated and are not touched by US1–US5.

## Delivery Design

1. **Persistence**: Introduce one ordered `PRAGMA user_version` runner with a pre-step backup and transactional failure handling. Later slices add one migration step each to this runner.
2. **Authority**: Add candidate source-run grouping, workspace shells, append-only authoritative revisions, active pointers, and approved-only export. Generation paths stop calling authoritative mutation methods.
3. **Draft/run**: Separate working buffers from immutable draft rows; persist runs and receipts; thread `AbortSignal` through adapters and CLI process handling; make cancellation/failure win finalization.
4. **Audit/approval**: Persist layered audit runs/findings/waivers and bind approval to exact current revision/input evidence in one transaction.
5. **Settlement**: Persist evidence-bearing proposal decisions, accepted actual summaries, thread references, analyzer outcomes, and project continuity dirtiness.
6. **Surfaces**: Add the Chapter Desk only after the backend gates pass, then add the option boards, Review Ledger, segmented recovery, and Reader/export/keyboard polish in the contract order.

## Dependency and Verification Rules

- Tests are written first and must fail for the new boundary before implementation tasks begin.
- US1 is the MVP after Setup and Foundational prerequisites; each later story includes earlier tests in its cumulative checkpoint.
- US2 depends on US1’s migration runner; US3 depends on US2’s authority and workspace persistence; US4 depends on US3’s immutable draft identity; US5 depends on US4’s approval boundary; US6 depends on all 0A–0E stories.
- US7–US10 follow the phase order in `UX_WORKFLOW.md` and do not back-port their UI into earlier stories.
- Each 0A–0E story ends with `npm test` and `npx tsc --noEmit`; later stories use the same gates.
- No task is marked parallel when it edits the same file as another parallel task or depends on an incomplete task.

## Complexity Tracking

No constitution violations require an exception. The migration runner, revision records, run status, receipts, findings, waivers, and settlement proposals are contract-required structures tied to explicit invariants and readiness tests, not discretionary architecture.
