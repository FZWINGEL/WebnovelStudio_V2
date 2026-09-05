# Feature Specification: WebnovelStudio V2 UX Workflow Contract

**Feature Branch**: `001-ux-workflow-contract`

**Created**: 2026-08-17

**Status**: Implementation reference. V2 now contains the workflow and stabilization work; see [the current-state review](../../CURRENT_STATE_REVIEW.md) for verified behavior and remaining gaps. Requirements below are targets, not claims that every acceptance condition is proven.

**Input**: User description: Execute the Spec Kit workflow for WebnovelStudio V2 so UX_WORKFLOW.md can be built as independently testable slices with explicit parallelizable tasks.

## User Scenarios & Testing

The feature is a staged product contract. Each story maps one-to-one to the corresponding slice or phase in `UX_WORKFLOW.md` §13. A story is independently testable through its tagged readiness tests and all earlier tests; later stories do not authorize bypassing earlier authority, persistence, draft, audit, or settlement boundaries.

### User Story 1 - Safe persistence floor (Priority: P1)

As a local author, I want the application to open and upgrade an existing project safely so that my project data survives schema evolution and a failed upgrade cannot leave me working in a partially migrated database.

**Why this priority**: Every later workflow boundary depends on durable, trustworthy persistence. This is the MVP foundation and must be safe before authoring behavior changes.

**Independent Test**: Open a database created by the pre-runner schema, verify ordered upgrades preserve project data, simulate a failing upgrade, verify a backup and recovery error, then start again and verify idempotent startup. This proves readiness tests 21 and 23 without any later workflow slice.

**Acceptance Scenarios**:

1. **Given** a database at the pre-runner schema with existing project data, **When** the application opens it, **Then** pending upgrades run in order and the existing data remains readable.
2. **Given** a migration step that fails, **When** the application attempts the upgrade, **Then** it restores transactional consistency, leaves a pre-migration backup, and surfaces a recovery error instead of opening the partial result.
3. **Given** a database that completed the upgrade once, **When** the application starts again, **Then** no migration is applied twice and the project opens normally.

### User Story 2 - Explicit authority boundary (Priority: P2)

As an author, I want generation and manual edits to remain inspectable candidates until I explicitly commit them, while previous authoritative revisions remain readable, so that experimentation never silently changes canon or destroys history.

**Why this priority**: Choice-first authorship and non-destructive history are the central trust boundary. The application must close direct-write and destructive paths before any broad writing UI is presented.

**Independent Test**: Generate and regenerate planning artifacts, edit or retire an existing authoritative record, operate a chapter workspace without a committed plan, commit explicitly, and request exports at approved and unapproved states. Verify readiness tests 1, 2, 12, 16, 19, 22, and 24.

**Acceptance Scenarios**:

1. **Given** an existing arc, termbase, or chapter-outline authority, **When** generation is repeated, **Then** only durable candidates change until an explicit commit is made.
2. **Given** an accepted chapter plan, **When** the chapter is regenerated, **Then** its accepted plan remains active and earlier candidates remain queryable.
3. **Given** an entity, term, plot thread, arc, summary, or plan with an active revision, **When** the author edits or retires it, **Then** the prior revision remains readable and deletion retires the active pointer rather than erasing history.
4. **Given** a chapter workspace with beat edits or pinned threads but no committed plan, **When** the author saves the working plan, **Then** only the working copy changes; **When** the author commits the plan, **Then** one new authoritative revision is created and becomes active.
5. **Given** unapproved prose, **When** a chapter or project export is requested, **Then** the export rejects or omits that prose according to the explicit partial-export contract and never falls back to the newest draft.

### User Story 3 - Draft and provider-run boundary (Priority: P3)

As an author, I want working prose, immutable draft revisions, provider runs, receipts, and cancellation to be distinct so that a failed, cancelled, or edited attempt cannot be mistaken for a completed draft.

**Why this priority**: Draft identity and honest cancellation are prerequisites for trustworthy audits and approval. They also prevent billing and persistence behavior from being represented falsely in the UI.

**Independent Test**: Generate through the mock provider, edit and save working prose, cancel delayed output, exercise a complete response after cancellation, and exercise a Windows CLI non-zero exit with stdout. Verify readiness tests 7, 13, 25, 26, and 27.

**Acceptance Scenarios**:

1. **Given** an editor working copy, **When** the author types, **Then** no immutable draft revision is created; **When** the author saves, **Then** a new child revision is created and the working copy remains distinguishable from it.
2. **Given** an in-flight provider request, **When** the author presses the visible Stop control, **Then** the provider request is aborted, emitted text is retained only as a partial candidate, and no completed candidate is finalized.
3. **Given** cancellation was requested before a provider response completes, **When** the response arrives, **Then** the run is recorded as cancelled and the stored output is partial even if the response is complete.
4. **Given** a CLI exits non-zero after emitting stdout, **When** the run is persisted, **Then** it is failed/partial and cannot be approved; on Windows, the child process tree is terminated by abort.

### User Story 4 - Audit and approval gate (Priority: P4)

As an author, I want each saved draft revision audited against the exact plan, canon, terminology, and rules it used, so that approval is blocked by unresolved hard findings and never relies on stale or missing audit evidence.

**Why this priority**: Approval is the last gate before settlement. It must be deterministic, revision-bound, and explicit about waivers before any prose can become approved.

**Independent Test**: Attempt approval for an unaudited draft, an edited draft, a draft with changed audit inputs, and a draft with a hard finding. Verify the application rejects unsafe approval and accepts only a corrected or explicitly waived result. Verify readiness tests 4 and 5.

**Acceptance Scenarios**:

1. **Given** a draft with no current L1 run, or with a revision/input change after L1, **When** approval is requested, **Then** approval is rejected as stale or unaudited.
2. **Given** a hard L1 finding, **When** the author attempts approval without correction or a reasoned waiver, **Then** approval is rejected.
3. **Given** a hard finding with an explicit waiver rationale and otherwise current audit inputs, **When** approval is requested, **Then** the waiver is recorded and the approval decision is evaluated atomically against the selected revision.

### User Story 5 - Settlement and continuation gate (Priority: P5)

As an author, I want post-write facts and thread changes presented as evidence-bearing settlement proposals, with a manual fallback, so that continuing to the next chapter uses accepted actual continuity rather than an unverified plan.

**Why this priority**: Settlement is where approved prose becomes usable continuity. It must preserve author control while ensuring continuity-critical debt cannot silently cross a chapter boundary.

**Independent Test**: Create and update a thread, approve a draft, analyze or manually add settlement proposals, accept/edit/reject them, enter an actual summary, reopen a settled chapter, and attempt Continue through provider outage and dirty-continuity cases. Verify readiness tests 9, 10, 18, 20, 28, and 29.

**Acceptance Scenarios**:

1. **Given** approved prose, **When** settlement runs, **Then** each analyzer-origin canon or thread proposal carries its source draft, quoted evidence, criticality, confidence, and decision status.
2. **Given** a pending or deferred continuity-critical proposal or no accepted actual summary, **When** Continue is requested, **Then** continuation is blocked; rejecting a summary does not satisfy the gate.
3. **Given** an unavailable or failed analyzer, **When** the author adds missing proposals and enters an actual summary by hand, **Then** settlement can complete without deadlock; rejecting an evidenced critical proposal requires a decision note.
4. **Given** a settled chapter N, **When** the author explicitly reopens and accepts a change, **Then** continuity is marked at risk from chapter N+1 onward, existing later prose remains preserved and not auto-unapproved, and new continuation blocks until reconciliation.
5. **Given** settlement is complete, **When** the next chapter context is compiled, **Then** it uses the accepted actual summary and not the planned outline summary.

### User Story 6 - Chapter Desk vertical slice (Priority: P6)

As an author, I want one complete Chapter Desk loop against the mock provider so that I can plan beats, inspect a frozen context receipt, draft, revise, audit, approve, settle, and continue without manually entering a prompt.

**Why this priority**: This is the smallest usable writing experience, but it is intentionally downstream of all five safety slices. It demonstrates the product loop without broad setup or reader polish.

**Independent Test**: Run the single-project Chapter Desk fixture through Plan → Write → Finalize, inspect the immutable receipt and its run history, and verify the workflow-state response reports orthogonal facets. Verify readiness tests 17 and 30.

**Acceptance Scenarios**:

1. **Given** a committed chapter plan, **When** drafting starts, **Then** the application freezes an immutable receipt containing the application-authored messages/options and included/dropped sources, attributable to the run.
2. **Given** a chapter in any overlapping workflow condition, **When** workflow state is requested, **Then** generation, plan, draft, audit, settlement, continuity, debt, and reasons are returned as separate facets rather than one combinatorial status.
3. **Given** the mock provider and a project fixture, **When** the author completes the loop, **Then** the first chapter can be approved and settled without typing a prompt by hand.

### User Story 7 - Option model and Story Setup boards (Priority: P7)

As an author, I want to compare and independently commit candidates for characters and other setup boards so that one generated alternative does not force or erase another author choice.

**Why this priority**: Setup becomes useful only after the backend candidate boundary is safe. This slice adds richer option semantics and then exposes the repeated board interaction.

**Independent Test**: Generate one candidate batch, independently commit multiple character candidates, regenerate the stage, and verify committed options remain while only active uncommitted options become superseded. Verify readiness tests 3 and 14.

**Acceptance Scenarios**:

1. **Given** multiple character candidates from one batch, **When** the author commits two independently, **Then** both commitments remain and are represented separately.
2. **Given** committed and active uncommitted candidates, **When** the stage regenerates, **Then** committed candidates remain and only prior active, uncommitted candidates become superseded.
3. **Given** candidate cards, **When** the author edits or merges them, **Then** the result is a new inspectable candidate with parent lineage; only the explicit commit changes authority.

### User Story 8 - Evidence, L2, and Review Ledger (Priority: P8)

As an author, I want L2 results and deferred quality debt to remain evidence-bearing and visibly distinct from L1 approval, so that provider or parse failures never appear as a false pass and I can review non-critical work later.

**Why this priority**: This deepens trust and reviewability after the manual loop works. It does not weaken the earlier deterministic approval boundary.

**Independent Test**: Skip L2, force an L2 provider/parse failure, and run a successful or issue-bearing L2 review. Verify statuses remain distinct and the Review Ledger shows evidence, waived debt, proposals, and run history without promoting unavailable or failed L2 to passed. Verify readiness test 6.

**Acceptance Scenarios**:

1. **Given** L2 is skipped, **When** the Audit surface is shown, **Then** its status is `not_run`.
2. **Given** L2 provider or parsing fails, **When** results are stored, **Then** its status is `unavailable` or `failed`, never `passed`.
3. **Given** deferrable proposals or waived findings, **When** the Review Ledger is opened, **Then** items remain grouped with source chapter, quoted evidence or waiver reason, decision state, and run history.

### User Story 9 - Segmented drafting and recovery (Priority: P9)

As an author, I want a beat replacement and interrupted-run recovery flow so that I can replace one segment with focused context and resume an interrupted attempt as a linked candidate without silently changing the rest of the draft.

**Why this priority**: Segmentation and recovery are advanced productivity features that must build on immutable drafts, receipts, and real abort behavior.

**Independent Test**: Generate a segmented draft, replace one beat segment, verify the old audit is invalidated and other segments are unchanged, then restart with an orphaned run and use Resume to create one linked replacement run without auto-starting it. Verify readiness tests 8 and 11.

**Acceptance Scenarios**:

1. **Given** a segmented draft and an audited revision, **When** one beat is regenerated and accepted, **Then** only that segment changes, a new assembled draft revision is created, and the prior audit is stale.
2. **Given** an orphaned running attempt after restart, **When** the author opens run history, **Then** the run is interrupted and read-only; **When** the author selects Resume, **Then** one linked replacement run reuses the frozen request and receipt but does not start automatically.

### User Story 10 - Reader, export, keyboard, and workflow polish (Priority: P10)

As an author, I want a distraction-free approved reader/export experience and safe keyboard navigation so that I can review a continuous manuscript and move through the workflow without shortcuts that accidentally commit canon or spend money.

**Why this priority**: Reader and polish improve repeated use after the manual loop and recovery behavior are proven. They must preserve approved-only export and all earlier gates.

**Independent Test**: Run the deterministic 20-chapter mock experiment and exercise approved-only Reader/export behavior and the documented keyboard grammar. Verify continuity, candidate preservation, canon history, and export boundaries remain intact; this covers readiness test 15 and the phase-5 acceptance criteria in `UX_WORKFLOW.md`.

**Acceptance Scenarios**:

1. **Given** a project containing approved and unapproved chapters, **When** the author opens Reader or requests export, **Then** only approved prose is shown or included, with omitted chapters reported only when explicit partial export is requested.
2. **Given** candidate or commit surfaces, **When** the author uses arrow keys or `Alt+1–9`, **Then** focus changes without committing; **When** the author uses `Ctrl/⌘+Enter`, **Then** only the focused candidate commits; `Esc` closes only the topmost overlay and Stop remains the provider-abort control.
3. **Given** the deterministic 20-chapter mock run, **When** it completes, **Then** chapter order, approved revisions, accepted summaries, threads, candidate rows, and canon history are preserved.

## Edge Cases

- A migration backup cannot be created or a migration fails: the project must remain unopened or visibly recoverable, with no partially migrated state presented as usable.
- A regenerate request returns zero, malformed, failed, or cancelled output: the prior candidates and authority remain intact; any emitted text is a durable partial/failed candidate where applicable.
- A chapter workspace is opened without a plan, with stale plan inputs, or with pinned threads: working-plan persistence must not create an authoritative revision until explicit commit.
- A working prose buffer is edited repeatedly, the process restarts, or save races with audit: keystrokes remain a working copy, saves create child revisions, and audits bind to the saved revision.
- A provider returns a complete response after cancellation or exits non-zero with stdout: cancellation or failure wins and the output cannot be finalized or approved.
- L1 is missing, stale, blocked, or waived without a rationale: approval must remain blocked until the exact current revision is corrected or explicitly waived.
- L2 is skipped, unavailable, failed, or reports issues: its status must remain distinct and must never be displayed as a pass.
- A settlement analyzer misses a change, is unavailable, or fails: the author can add a proposal and actual summary manually; continuity-critical decisions still gate Continue.
- A summary is rejected, a critical proposal is deferred, or a rejected evidenced proposal lacks a decision note: settlement remains incomplete.
- A settled earlier chapter is reopened: later prose remains readable and not auto-unapproved, but continuity is at risk and new continuation blocks until reconciliation.
- A project is non-progression or uses CJK text: setup checklists and length validation use applicable rules rather than requiring irrelevant power systems or whitespace word counts.
- A user uses browser-conflicting shortcuts: canon commitment and expensive generation require the safer visible/modified-key grammar; `Esc` never cancels a billed run.

## Requirements

### Functional Requirements

#### Non-negotiable workflow invariants

- **FR-001**: The application MUST require an explicit human commit before any fact, relationship, thread status, terminology, chapter summary, chapter plan, or other authoritative content becomes canon. Generation MAY persist run and candidate metadata and coarse derived status, but MUST NOT perform equivalent authoritative content mutations directly.
- **FR-002**: Every authoring generation attempt MUST create a durable run record, and every successful, failed, or cancelled authoring attempt that emits content MUST create a durable candidate or partial candidate. Repeated generation MUST preserve prior candidates.
- **FR-003**: For each generation run, the author MUST be able to inspect the exact application-authored messages, context sources, provider options, and omissions sent through the application, with any provider-internal wrapper clearly outside the promise.
- **FR-004**: Running L1 MUST be unskippable before approval. Blocking findings MUST require correction or a deliberate waiver with a reason; locked-term violations MUST be blockers; configurable cliché matches MUST remain warnings by default; L2 MUST remain evidence-bearing and distinct from L1.
- **FR-005**: A visible Stop action MUST abort the in-flight provider request, including the relevant CLI process tree on Windows; a UI-only flag is not sufficient.
- **FR-006**: A failed or cancelled run MUST never finalize text as completed or approved. Any emitted output MUST remain a partial/failed candidate.
- **FR-007**: Unresolved quality debt, findings, waivers, and deferrable proposals MUST remain visible in the appropriate audit or review surface.
- **FR-008**: Continue MUST require an accepted actual chapter summary and a decision on every continuity-critical proposed change; continuity-critical proposals MUST NOT be deferred, and rejecting a summary MUST require a replacement.

#### Slice and phase requirements

- **FR-009**: The persistence floor MUST apply ordered, transactional schema upgrades, create a pre-upgrade backup, roll back failed steps, surface recovery errors, and make repeated startup idempotent.
- **FR-010**: The authority boundary MUST preserve candidate rows on regeneration, group generated alternatives by source run, preserve accepted plans, append authoritative revisions, support manual edit/retirement through the same revision path, and enforce approved-only single and project export behavior.
- **FR-011**: The draft/run boundary MUST distinguish working plan/prose copies, immutable saved draft revisions, generation runs, immutable context receipts, cancellation state, partial output, and provider failure.
- **FR-012**: The audit and approval boundary MUST store audit runs and findings by layer and exact draft/input fingerprint, store waiver rationale, and evaluate approval atomically against current L1 evidence and the selected revision.
- **FR-013**: The settlement boundary MUST persist analyzer runs and evidence-bearing proposals, support individual accept/edit/reject/add/manual-summary decisions, support manual completion during analyzer failure, persist thread origination and plan references, and mark later continuity at risk after a settled chapter is reopened.
- **FR-014**: The Chapter Desk vertical slice MUST provide Plan, Write, and Finalize actions over a mock-provider project, including frozen receipts and orthogonal workflow-state facets.
- **FR-015**: The option model and Story Setup boards MUST support non-exclusive commits, candidate lineage, field-level comparison/merge preview, and superseding only prior active uncommitted candidates on regeneration.
- **FR-016**: The evidence and Review Ledger phase MUST distinguish L2 `not_run`, `passed`, `issues_found`, `unavailable`, and `failed`, and expose evidence, quality debt, proposal decisions, and run history.
- **FR-017**: The segmented drafting phase MUST represent beat-linked segments, produce replacement candidates, invalidate audits after accepted replacement, and create linked Resume runs from frozen requests and receipts without auto-start.
- **FR-018**: The Reader/export/polish phase MUST provide distraction-free approved reading, approved-only derived export, safe keyboard grammar, layout/command navigation as applicable, and a bounded 20-chapter mock validation before optional automation is considered.

### Readiness-test traceability

The following mapping is normative and mirrors `UX_WORKFLOW.md` §16. Each test is represented by at least one TDD task in `tasks.md`.

| Story | Phase | Readiness tests |
|---|---|---|
| US1 | 0A Persistence floor | 21, 23 |
| US2 | 0B Authority boundary | 1, 2, 12, 16, 19, 22, 24 |
| US3 | 0C Draft/run boundary | 7, 13, 25, 26, 27 |
| US4 | 0D Audit and approval | 4, 5 |
| US5 | 0E Settlement and continuation | 9, 10, 18, 20, 28, 29 |
| US6 | 1 Chapter Desk vertical slice | 17, 30 |
| US7 | 2 Option model and Story Setup boards | 3, 14 |
| US8 | 3 Evidence, L2, Review Ledger | 6 |
| US9 | 4 Segmented drafting and Resume | 8, 11 |
| US10 | 5 Reader/export/keyboard polish and experiment | 15 |

## Key Entities

- **Project**: The local novel workspace, including continuity-dirty state and target-language rules.
- **Generation option**: A durable candidate alternative grouped by its source run; later phases add status, lineage, comparison, and merge metadata.
- **Chapter workspace**: A durable chapter identity that can hold a working plan and working prose before either is committed.
- **Authoritative revision**: An append-only committed payload for an arc, canon entity, term, plot thread, chapter plan, or chapter summary, with an active pointer and readable parent history.
- **Chapter draft revision**: An immutable saved prose revision with parent, content identity, origin, run link, approval pointer, and partial status.
- **Generation run**: A durable attempt with frozen request, provider/model options, lifecycle status, cancellation/error details, and receipt link.
- **Context receipt**: An immutable record of application-authored messages, source revisions, inclusion/drop decisions, estimates, provider options, and run attribution.
- **Audit run, finding, and waiver**: Layered audit evidence bound to a draft and input fingerprint, plus explicit rationale for waived findings.
- **Settlement run and proposal**: Evidence-bearing post-write analysis and individual author decisions for summary, canon, term, hook, and thread changes.
- **Draft segment**: A Phase 4 beat-linked prose unit with replacement lineage; it does not exist in the Phase 0–1 whole-draft model.
- **Workflow-state facets**: Orthogonal generation, plan, draft, audit, settlement, continuity, debt, and reason values used by the Chapter Desk.

## Success Criteria

### Measurable Outcomes

- **SC-001**: All 30 readiness tests in `UX_WORKFLOW.md` §16 have a tagged, independently executable test task, with no test task assigned to a later phase than its contract mapping.
- **SC-002**: A database upgrade either completes with all pre-existing project data readable or stops with a recovery error and backup; no simulated migration failure opens a partially migrated project.
- **SC-003**: Across the authority, draft, audit, and settlement slices, 100% of tested direct-write, destructive-regenerate, stale-approval, partial-output, and unapproved-export scenarios are rejected or preserved according to the contract.
- **SC-004**: A mock-provider author can complete the first chapter’s Plan → Write → Finalize loop without manually typing a generation prompt after Phase 1.
- **SC-005**: Every generation receipt test can answer which application-authored messages/options and which included/dropped sources were used for the run, with immutable attribution after reload.
- **SC-006**: Every continuity-critical settlement case either reaches a recorded decision and accepted actual summary or blocks Continue with a visible reason; analyzer outage alone never deadlocks settlement.
- **SC-007**: The deterministic 20-chapter mock run preserves chapter order, approved revisions, accepted summaries, candidate rows, threads, and canon history, and no partial export includes unapproved prose.
- **SC-008**: No broad writing UI task appears before US6, and no Phase 0 slice is represented as one combined implementation task.

## Assumptions

- The existing local-first project and its named model-provider/mock surfaces remain the implementation base; this feature contract does not introduce a new stack or provider framework.
- There is one local author/workspace and no multi-user authorization requirement in these slices.
- Existing typed projections may remain for query convenience, but append-only revisions and explicit pointer changes are the authority boundary.
- The simplest inspectable SQLite/JSON/Markdown representation is preferred; hashes are used only where an exact equality/freshness check is required and may be replaced by cheaper equality when sufficient.
- `generation_runs.status` is a small persisted status column, not an intent state machine, lease protocol, or recovery subsystem.
- CJK length rules use the applicable character/grapheme unit, while whitespace-delimited languages use words; non-progression genres are not forced to supply a power ladder.
- Phase 1 uses whole-chapter mock drafting; segmented drafting and Resume are intentionally deferred to Phase 4.
- The current UI remains the model-picker playground until US6; Story Setup, Review Ledger, and Reader surfaces are not retrofitted into US1–US5.
- `UX_WORKFLOW.md` and `AGENTS.md` remain the governing product and engineering documents; this feature artifact describes planned implementation and must not be read as shipped behavior.
