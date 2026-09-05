# Workflow-State Contract

**Feature**: WebnovelStudio V2 UX Workflow Contract
**Endpoint**: `GET /chapters/:id/workflow-state`
**Source**: `UX_WORKFLOW.md` §4.2 and §16 test 30

## Response shape

```ts
type WorkflowState = {
  generation: "idle" | "running" | "failed" | "cancelled" | "partial";
  plan: "missing" | "candidate" | "committed" | "stale";
  draft: "none" | "candidate" | "approved";
  audit: "required" | "passed" | "blocked" | "stale" | "unavailable";
  settlement: "not_started" | "pending" | "complete";
  continuity: "clean" | "at_risk";
  debtCount: number;
  reasons: WorkflowReason[];
};

type WorkflowReason = {
  code: string;
  message: string;
  severity: "info" | "warning" | "blocking";
  source?: {
    kind: "run" | "draft" | "audit" | "finding" | "proposal" | "project" | "plan";
    id: string;
  };
};
```

Implementations may add non-breaking explanatory fields, but the listed facet names and values are stable contract values.

## Derivation rules

- `generation` is derived from the latest relevant run, cancellation, failure, interruption, or partial candidate.
- `plan` is `missing` when the workspace has no working/active plan, `candidate` when a working plan exists without commit, `committed` when an active plan revision is current, and `stale` when required inputs changed after the plan revision.
- `draft` is `none` when no candidate exists, `candidate` when the latest output is not approved, and `approved` when the chapter’s approved pointer identifies the current approved revision.
- `audit` is `required` when no current L1 exists, `stale` when audited inputs no longer match, `blocked` when current L1 has unwaived blockers, `passed` when the current L1 gate is clear, and `unavailable` when the latest relevant audit cannot run. L2 status is reported separately in audit evidence and is never collapsed into this L1 facet.
- `settlement` is `not_started` before settlement, `pending` while any required continuity-critical decision or accepted actual summary is missing, and `complete` when the Continue gate is satisfied.
- `continuity` is `at_risk` when project dirtiness reaches this chapter or later; existing prose is still readable and not auto-unapproved.
- `debtCount` counts unresolved/waived quality debt surfaced by the audit/review model; it is not a pass/fail substitute.
- `reasons` explains every blocking or material warning, including stale audit inputs, missing actual summary, pending critical proposal, dirty continuity, dropped critical context, or provider failure.

## Primary display priority

The UI may derive one primary pill for convenience using this priority:

1. generation running
2. blocked audit
3. settlement pending
4. continuity at risk
5. idle/other

This display priority is not persisted as workflow truth and must not replace the facets.

## Example

```json
{
  "generation": "idle",
  "plan": "committed",
  "draft": "candidate",
  "audit": "blocked",
  "settlement": "not_started",
  "continuity": "clean",
  "debtCount": 1,
  "reasons": [
    {
      "code": "l1_blocker",
      "message": "A locked-term substitution must be corrected or waived before approval.",
      "severity": "blocking",
      "source": { "kind": "finding", "id": "finding-123" }
    }
  ]
}
```
