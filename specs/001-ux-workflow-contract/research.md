# Research: UX Workflow Contract Design Decisions

**Feature**: [spec.md](spec.md)
**Source contract**: `UX_WORKFLOW.md` §§0, 1.1, 7, 8, 10, 11, 13, 14, 16
**Date**: 2026-08-17

This research resolves the implementation choices called out by the approved workflow and constitution. It treats the current source as a pre-Phase-0 baseline, not as evidence that the target behavior already exists.

## Decision 1: Ordered migration runner

**Decision**: Use one small runner based on SQLite `PRAGMA user_version`. Each schema change is one ordered, transactional step. Before each step, create a pre-migration backup. On failure, roll back, surface a recovery error, and do not open the partially migrated project. A second startup must be idempotent.

**Rationale**: This is the minimum durable mechanism required by tests 21 and 23 and the contract’s migration boundary. `CREATE TABLE IF NOT EXISTS` in the current bootstrap cannot backfill existing databases or guarantee ordered later changes.

**Alternatives considered**:

- ORM migration framework: rejected because it adds a second persistence abstraction and migration culture without a demonstrated need.
- Downgrade graph or distributed migration lock: rejected for a single local author/workspace and explicitly forbidden by the constitution.
- One large replacement schema: rejected because it cannot safely preserve pre-runner data or isolate a failing step.

## Decision 2: Never-delete option rows

**Decision**: Phase 0B adds `generation_options.source_run_id` as a grouping UUID and removes destructive clearing from regenerate paths. All prior options remain queryable. Phase 2, not 0B, adds `status`, lineage, non-exclusive commit, comparison, and `superseded` behavior. Only an explicit project deletion may remove option rows.

**Rationale**: This directly satisfies invariant 2 and separates the minimum preservation fix (test 22) from the richer option model (tests 3 and 14). The run grouping can be reused by `generation_runs` in Phase 0C without introducing a second batch table.

**Alternatives considered**:

- Reusing one `is_selected` flag: rejected because focused, shortlisted, committed, and superseded are different states.
- Replacing a stage’s rows on every regenerate: rejected because it destroys rejected and committed provenance.
- Adding a new `generation_batches` table immediately: deferred; `source_run_id` is sufficient until run-less edit/merge groups prove otherwise.

## Decision 3: Hashes versus cheaper equality

**Decision**: Keep only isolated content/input fingerprints required to identify exact prose and the revision sets inspected by an audit or receipt. Treat `content_hash`, `prose_hash`, `input_hash`, `canon_revision_set_hash`, and `termbase_revision_set_hash` as equality-check values, not a chain. Build revision-set fingerprints from the sorted revision identifiers recorded in the receipt. Prefer revision IDs or a project revision counter in any path where they prove freshness without hashing payloads; do not add predecessor verification or hidden hash state.

**Rationale**: Approval must distinguish the exact saved prose and the exact plan/canon/termbase/rule inputs audited. The named fields make that check explicit and inspectable, while the cheaper-equality rule honors AGENTS.md’s anti-overengineering constraint.

**Alternatives considered**:

- Hash chains across revisions: rejected explicitly by `AGENTS.md` and `UX_WORKFLOW.md` §14.
- Hashing every payload on every read: rejected as unnecessary overhead when immutable revision IDs already identify the source set.
- A single global “current” boolean: rejected because it cannot explain which inputs made an audit stale.

## Decision 4: `generation_runs.status` is a status column, not a state machine

**Decision**: Persist one status value (`queued`, `running`, `completed`, `failed`, `cancelled`, or `interrupted`) with timestamps, frozen request, provider/model/options, error, and cancellation time. Write it at start, terminal outcome, and startup orphan sweep. Keep an in-process `runId → AbortController` map only for active requests. Phase 4 Resume creates a linked replacement run; it does not recover a dead stream.

**Rationale**: Tests 7, 11, 26, and 27 need durable run truth and safe restart behavior, but no lease, transition table, or recovery protocol is needed for a local single-user application.

**Alternatives considered**:

- Intent state machine with leases and recovery: rejected because it recreates the V1 complexity explicitly rejected by the project.
- In-memory-only run state: rejected because restart, auditability, and cancellation race tests require durable truth.
- Treating interrupted as completed: rejected because Resume must be explicit and partial output must remain a candidate.

## Decision 5: Windows CLI abort behavior

**Decision**: Thread `AbortSignal` through every HTTP provider and CLI adapter. On Windows, abort the spawned CLI child and its process tree using the existing subprocess boundary; a non-zero exit is failed even when stdout exists, and stdout is retained only as partial output. The run’s persisted cancellation timestamp wins any later complete provider response.

**Rationale**: A UI flag cannot stop billing or a running CLI. Tests 7, 26, and 27 require provider reachability, process-tree termination, and race-safe persistence. The approach stays local to the existing adapter layer and does not add a worker fleet.

**Alternatives considered**:

- Stop only reading the response: rejected because the provider/CLI continues running and may continue billing.
- Kill only the direct child: rejected on Windows because descendants can survive.
- Treat non-zero plus stdout as success: rejected because partial/failed content cannot be approved.

## Decision 6: Approved-only export

**Decision**: Remove all fallback-to-newest-draft behavior. A single-chapter export without an approved draft returns a conflict response. A project export returns a conflict when any chapter is unapproved unless `partial=true`; partial export omits unapproved chapters and reports omitted chapter numbers. Export remains derived from approved prose and is never stored as a second manuscript copy.

**Rationale**: The current fallback can leak the newest unapproved or cancelled partial text. This is the minimum safe boundary for test 16 and the Reader/export surface.

**Alternatives considered**:

- Export the newest available draft: rejected because newest is not approved and may be partial.
- Silently omit unapproved chapters by default: rejected because a complete export request must fail visibly rather than hide incompleteness.
- Maintain a separately stored manuscript export: rejected because it creates a second source of truth.

## Decision 7: Phase gates and UI timing

**Decision**: Keep US1–US5 backend/domain/API-only. Start broad UI work at US6 with the Chapter Desk vertical slice. Story Setup begins at US7, the Review Ledger at US8, segmented recovery at US9, and Reader/export/keyboard polish at US10.

**Rationale**: The contract explicitly rejects a UI that promises choice-first behavior while generation is still direct-mutating, approval is unconditional, or stop is fake. The ordering lets each surface consume a proven boundary.

**Alternatives considered**:

- Build Story Setup first against current routes: rejected by `UX_WORKFLOW.md` §3.2 and §13.
- Build the Chapter Desk on the existing mutation-first pipeline: rejected because it would visually promise the new invariants before they exist.
- Implement all Phase 0 in one task: rejected by the contract and constitution.
