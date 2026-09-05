# HTTP/API Contract

**Feature**: WebnovelStudio V2 UX Workflow Contract
**Source**: `UX_WORKFLOW.md` §§4.2, 5, 7, 8, 10, 11, 16

This document describes the target application-facing HTTP behavior. It is not a claim that all routes exist in the current tree. Request and response bodies use the existing project identifiers and domain schemas; implementations must preserve the stated authority and error semantics.

## Common response rules

- JSON success responses identify the affected project/chapter/run/revision where relevant.
- Validation failures use a stable error code and field details.
- Conflict responses identify the stale revision/input or unresolved gate and must not silently mutate state.
- Provider failures are represented as durable run/audit/settlement status and a clean retryable message; provider keys never appear in browser payloads.
- Manuscript text is not written to default logs.

## Endpoint contract

| Method and path | Purpose | Success | Required failure/guard behavior |
|---|---|---|---|
| `GET /chapters/:id/workflow-state` | Read orthogonal Chapter Desk facets | Returns the facet object in [workflow-state.md](workflow-state.md) | Must not return one combinatorial workflow enum |
| `GET /projects/:id/export` | Derived Markdown/TXT/HTML project export | Returns approved prose; `partial=true` may omit unapproved chapters and reports omitted numbers | Without `partial=true`, any unapproved chapter returns `409`; partial output never includes unapproved prose; dirty continuity warns |
| `GET /chapters/:id/export` | Derived Markdown chapter export | Returns only approved chapter prose | No approved draft returns `409`; no fallback to newest/unapproved/partial draft |
| `POST /projects/:id/bible/generate` and equivalent stage generation routes | Generate candidate alternatives | Persists run/candidate metadata and returns candidates/source run | Must not call authoritative content mutation; regenerate appends and never deletes prior options |
| `POST /chapters/:id/plan/generate` | Generate chapter beat candidates | Returns 2–3 candidates tied to `reference_id = chapter id` and `source_run_id` | Must not replace active plan or delete prior candidates |
| `PUT /chapters/:id/working-plan` | Autosave working plan | Returns current working-plan timestamp/payload | Must not create an authoritative revision |
| `POST /chapters/:id/plan/commit` | Commit the working plan | Returns new chapter-plan revision and active pointer | Requires current workspace; preserves prior revision; explicit commit only |
| `PUT /chapters/:id/working-prose` | Autosave editor buffer | Returns working-prose state | Must not create a draft revision on keystrokes/autosave |
| `POST /chapters/:id/draft-revisions` | Save immutable prose revision | Returns child draft revision and parent/origin metadata | Must bind future audit/approval to the saved row, not the buffer |
| `POST /chapters/:id/generate` | Start authoring generation | Returns/streams a run identifier and freezes a context receipt | Stop must reach provider; failed/cancelled output is partial/candidate only |
| `POST /runs/:id/stop` | Abort an active run | Records cancellation request and returns run status | Must abort provider/CLI work; later complete response cannot win persisted cancellation |
| `GET /runs/:id` | Read run and receipt attribution | Returns status, frozen request metadata, receipt link, provider/model/options, error/token usage where available | Interrupted runs are read-only until explicit Phase 4 Resume |
| `POST /chapters/:id/audits/l1` | Run deterministic audit | Returns persisted L1 run/findings | Run is bound to exact draft/input fingerprint; no current audit means approval remains blocked |
| `POST /chapters/:id/approve` | Approve one draft revision | Returns approved pointer when `approveDraft` checks pass | Rejects stale/unaudited/partial/cancelled drafts or unwaived blockers; L2 advisory statuses remain distinct |
| `POST /chapters/:id/settlement` | Analyze/persist settlement proposals | Returns settlement run and evidence-bearing proposals | Analyzer unavailable/failed remains a status; it does not silently mutate canon |
| `POST /settlement-proposals/:id/decision` | Accept, edit-and-accept, reject, or defer one proposal | Returns decision and resulting revision when accepted | No bulk accept; critical proposals cannot defer; evidenced critical rejection needs note; all authority changes use revision path |
| `POST /chapters/:id/settlement/manual-summary` | Enter actual summary | Returns accepted chapter-summary revision | Summary must be sourced from approved draft or explicit manual entry; rejection alone never completes settlement |
| `POST /chapters/:id/continue` | Open next chapter after settlement | Returns next chapter workspace/continuation context | Blocks on pending critical proposals, missing accepted actual summary, or unreconciled continuity dirtiness |
| `POST /chapters/:id/reopen` | Reopen settled chapter | Returns reopened state | Later chapters stay readable/not auto-unapproved; accepting a change marks project dirty from N+1 |

## Export query semantics

- `format` is one of `markdown`, `txt`, or `html` for project export; chapter export keeps its supported Markdown contract unless expanded by a later phase.
- `partial` defaults to `false`.
- A successful partial project response identifies omitted chapter numbers and contains no unapproved prose.
- `continuity_dirty_from_chapter` does not silently rewrite existing prose; it warns and blocks new continuation until reconciliation.

## Candidate/authority rules for all mutation routes

1. Generation endpoints create candidates and run metadata only.
2. Candidate commit, manual edit, retirement, proposal acceptance, and summary acceptance are explicit domain operations.
3. Every authority-changing operation leaves the prior revision readable.
4. Project deletion is the only permitted option-row deletion in this contract; regenerate is never destructive.
