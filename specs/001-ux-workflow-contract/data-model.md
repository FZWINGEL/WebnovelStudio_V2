# Data Model: UX Workflow Contract

**Feature**: [spec.md](spec.md)
**Source**: `UX_WORKFLOW.md` §8 and §16

The model is cumulative. Phase 0A introduces the migration mechanism; later slices add only the entities needed by their readiness tests. JSON payloads use the existing domain schemas and remain inspectable in SQLite.

## Project

The existing novel workspace.

Key fields used by this contract:

- `id`, existing project metadata, and `target_language` for applicable length units.
- `continuity_dirty_from_chapter`, nullable project-level marker set to `N + 1` after reopening and changing settled chapter N.

Relationships: owns chapters, generation options, authoritative revisions, runs, receipts, audits, and settlement proposals.

## Generation option

A durable candidate alternative produced by a generation attempt.

Fields:

- Existing option payload, stage, `reference_id`, and option index.
- `source_run_id`, nullable in Phase 0B and used as a grouping UUID; Phase 0C run rows reuse the same id.
- Phase 2: `status` (`active`, `superseded`, `discarded`, `committed`), `parent_option_ids`, `committed_at`, and optional `batch_id` only if run-less merge groups require it.

Rules: regenerate appends; it never deletes. Before Phase 2, prior rows remain inspectable and are not marked superseded. A committed option is not the only historical copy of the resulting authority.

## Chapter workspace

A durable chapter identity that can exist before a committed plan.

Fields:

- `id`, `project_id`, `chapter_number`, optional `arc_id`.
- `active_plan_revision_id`, nullable until Commit plan.
- `accepted_summary_revision_id`, nullable until settlement.
- `working_plan_json`, `working_plan_updated_at`.
- `working_prose`, `working_prose_updated_at`, `working_prose_based_on_draft_id`.
- Existing projected title/summary/beats may remain nullable query projections; they are not the authority.
- Existing approved-draft pointer and coarse status may remain as projections.

Working plan owns planned title/summary, POV, target length, tension, hook intent, beats, key events, and active entity/thread ids. Editing beats or pinning threads changes only the working copy. Commit plan creates one authoritative chapter-plan revision.

## Authoritative revision

An append-only committed payload for data that affects canon or continuity.

Fields:

- `id`, `project_id`, `target_type`, `target_id`, `parent_revision_id`, `payload`, `source_option_id`, `source_proposal_id`, `created_at`.
- Allowed `target_type`: `story_arc`, `canon_entity`, `term`, `plot_thread`, `chapter_plan`, `chapter_summary`.
- Stable authoritative tables gain `active_revision_id` where applicable.

Rules: every candidate commit and manual edit uses the same revision path; retirement clears/changes the active pointer while history remains readable. A chapter-summary payload contains the accepted actual summary, actual final hook, and source draft.

## Chapter draft revision

An immutable saved prose revision.

Fields:

- Existing draft fields plus `parent_draft_id`, `content_hash`, `origin` (`generated`, `hand_edited`, `repair`, `beat_replacement`), `run_id`, and `is_partial`.
- Chapter approved-draft pointer references the approved revision; prior revisions remain readable.

Rules: working prose is not a draft revision. Save creates a child row; keystrokes do not. L1 and approval bind to a saved row. Partial/failed/cancelled rows cannot be approved.

## Generation run

A durable attempt to generate or analyze content.

Fields:

- `id`, `project_id`, `stage`, `reference_id`, `context_receipt_id`, `resumed_from_run_id`.
- `frozen_request`, `status` (`queued`, `running`, `completed`, `failed`, `cancelled`, `interrupted`).
- `provider`, `model`, `options`, `token_usage`, `error`, `cancel_requested_at`, `created_at`, `completed_at`.

Rules: every attempt has a row. Startup changes orphaned `running` rows to `interrupted` once. Cancellation is persisted and wins finalization. Resume is a linked replacement run, not a continuation of a dead stream.

## Context receipt

An immutable record of the application-authored generation packet.

Fields:

- `id`, `project_id`, `chapter_id`, `plan_revision_id`.
- `canon_revision_set_hash`, `termbase_revision_set_hash` as isolated equality fingerprints, not hash-chain links.
- `sources_json` containing source ids/revisions, inclusion reason, priority, knowledge scope, estimates, included/dropped state, and drop reason.
- `system_message`, `user_message`, `provider_options`, `created_at`.

Rules: created/frozen when authoring generation starts; attributable to its run and linked history; later phases enrich source scope/truncation views without mutating the receipt.

## Audit run

A persisted audit attempt for one exact draft revision.

Fields:

- `id`, `draft_id`, `layer` (`l1` or `l2`), `status` (`not_run`, `passed`, `issues_found`, `unavailable`, `failed`).
- `input_hash`, `prose_hash`, `plan_revision_id`, `canon_revision_set_hash`, `termbase_revision_set_hash`, `rule_set_version`.
- `score`, `summary`, `error`, `created_at`.

L2 is advisory and remains distinct from L1. Phase 1 records `not_run`; Phase 3 may attempt live L2.

## Audit finding

A finding belonging to exactly one audit run.

Fields:

- `id`, `audit_run_id`, `draft_id`, `layer`, `type`, `severity` (`info`, `warning`, `blocker`), `message`, `quoted_span`, `suggested_fix`, `created_at`.

Rules: current blockers come from the latest completed current-input L1 run. Changing the draft, active plan, relevant canon, termbase, or deterministic rule set makes the audit stale.

## Finding waiver

An explicit author decision that allows a specific finding to remain.

Fields: `id`, `finding_id`, `rationale`, `created_at`.

Rules: a blocker requires correction or a waiver with a reason; a generic approval flag is not a waiver record.

## Settlement run

A post-approval analyzer attempt.

Fields: `id`, `chapter_id`, `source_draft_id`, `status` (`completed`, `unavailable`, `failed`), `error`, `created_at`.

Analyzer outage does not itself block manual settlement.

## Settlement proposal

An evidence-bearing candidate continuity change and its individual decision.

Fields:

- `id`, `project_id`, `chapter_id`, `source_draft_id` (nullable for author-added rows), `origin` (`analyzer`, `author`).
- `kind`: `summary`, `character_state`, `power`, `inventory`, `new_entity`, `timeline`, `thread_status`, `term`, or `hook`.
- `criticality`: `continuity_critical` or `deferrable`.
- `payload`, `quoted_evidence`, `confidence`, `decision` (`pending`, `accepted`, `rejected`, `deferred`), `decision_note`.
- `prior_revision_id`, `resulting_revision_id`, `decided_at`.

Rules: analyzer-origin chapter-derived rows require quoted evidence to be accepted. Continuity-critical rows cannot be deferred. Rejection of an evidenced critical update requires a decision note and a valid prior state; summary rejection requires a replacement actual summary. Acceptance creates/updates authoritative revisions through the commit service.

## Draft segment (Phase 4 only)

A beat-linked prose unit used for replacement candidates and recovery.

Fields: `id`, `draft_id`, `beat_id`, `sequence`, `prose`, `source_run_id`, `parent_segment_id`.

Rules: absent before Phase 4. Replacing one segment creates a candidate and a new assembled draft revision; it never splices an accepted draft in place.

## Workflow-state facets

The derived read model returned to the Chapter Desk:

- `generation`: `idle | running | failed | cancelled | partial`
- `plan`: `missing | candidate | committed | stale`
- `draft`: `none | candidate | approved`
- `audit`: `required | passed | blocked | stale | unavailable`
- `settlement`: `not_started | pending | complete`
- `continuity`: `clean | at_risk`
- `debtCount`: number
- `reasons`: structured reason entries

It is derived from workspace, revisions, runs, audits, waivers, settlement, and project continuity dirtiness. It is not a persisted combinatorial enum.

## Relationship summary

```text
Project
├── Chapter workspace
│   ├── working plan ──Commit plan──> Authoritative revision (chapter_plan)
│   ├── working prose ──Save──> Chapter draft revision ──L1/approval──> approved pointer
│   ├── Generation run ──freezes──> Context receipt
│   ├── Audit run ──contains──> Audit findings ──may have──> Finding waivers
│   └── Settlement run ──contains──> Settlement proposals ──decision──> revisions/summary
├── Generation options ──explicit commit──> Authoritative revision
├── Authoritative revisions ──active pointers──> arcs/entities/terms/threads/chapters
└── continuity_dirty_from_chapter ──affects──> workflow state, export, and Continue
```
