# Workflow Boundary Contracts

**Feature**: WebnovelStudio V2 UX Workflow Contract
**Source**: `UX_WORKFLOW.md` §§1.1, 5, 8, 10, 11, 14

## Candidate generation

```text
generate candidate batch
  → inspect / edit / merge / discard
  → explicit commit mutation
```

- A generation attempt creates a durable run.
- A successful, failed, or cancelled attempt that emits content creates a durable candidate or partial candidate.
- Regeneration appends candidates and preserves older rows.
- Generation may update run/candidate metadata and coarse derived status only; it cannot call authoritative create/update/delete behavior.

## Plan boundary

- A chapter workspace can exist without a committed plan.
- Working beat edits and thread pins autosave into `working_plan_json`.
- `Commit plan` copies the working payload into one immutable `chapter_plan` authoritative revision and updates the active pointer atomically.
- A later regeneration cannot overwrite the active plan or delete candidates.

## Draft boundary

- The editor buffer is working prose, not a revision.
- `Save revision` creates an immutable child `chapter_drafts` row.
- A generation run freezes one context receipt before provider work begins.
- A cancelled or failed run can store emitted text only as a partial candidate; it cannot finalize or approve it.

## Abort and finalization boundary

- Stop sets persisted cancellation state and aborts the provider request/process.
- The final persistence transaction re-reads cancellation state. Cancellation wins if requested before finalization.
- Provider non-zero exit is failed even when stdout is non-empty.
- Orphaned running rows become interrupted on startup; only Phase 4 Resume creates a linked replacement run.

## Audit and approval boundary

`approveDraft(draftId, expectedRevision, waiverIds)` must verify:

1. The selected revision is current.
2. The latest L1 run matches the current prose, plan, relevant canon, termbase, and rule-set inputs.
3. No blocker remains without an explicit waiver rationale.
4. L2 has a distinct status (`not_run`, `passed`, `issues_found`, `unavailable`, or `failed`) and advisory failure does not become pass.
5. The draft is not partial or cancelled.
6. Approval pointer mutation and approval decision are atomic.

Approval does not settle canon.

## Settlement and continuation boundary

- Settlement persists actual summary, canon, thread, terminology, timeline, inventory, power, and hook proposals.
- Analyzer-origin chapter-derived proposals require quoted evidence; author-added rows carry author input.
- Accept/reject/edit is individual; no bulk accept.
- Continuity-critical proposals cannot be deferred. Rejection of an evidenced critical update requires a decision note and valid prior state. Summary rejection requires a replacement.
- Analyzer unavailable/failed does not deadlock manual settlement.
- Continue requires no pending critical proposal, a decided valid prior state for rejected critical updates, an accepted actual summary, and no unreconciled continuity dirty range.

## Context receipt boundary

Every receipt exposes, immutably:

- source record and revision;
- inclusion reason and priority;
- knowledge scope;
- estimated tokens/characters;
- included/dropped state and drop reason;
- application-authored system/user messages;
- provider/model/options;
- originating run and linked history.

Provider-internal wrappers outside the application’s observation are not included in the exactness promise.

## Reopen boundary

- Reopen is explicit.
- Accepting a change to settled chapter N sets `continuity_dirty_from_chapter = N + 1`.
- Later prose stays readable and is not auto-unapproved.
- Workflow state reports continuity at risk; export warns; new Continue blocks until reconciliation.
