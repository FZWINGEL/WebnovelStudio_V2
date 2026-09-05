# Quickstart Validation Guide

**Feature**: WebnovelStudio V2 UX Workflow Contract
**Implementation status**: Runnable against the current V2 implementation. The full contract has remaining gaps documented in [CURRENT_STATE_REVIEW.md](../../CURRENT_STATE_REVIEW.md); passing mock tests does not establish live-provider or novel-quality acceptance.

## Prerequisites

- A local checkout on Windows or Linux; run commands from its repository root.
- Node.js 24 LTS (pinned in `.node-version`) and dependencies installed with `npm ci`.
- No live provider keys or installed CLIs are required; use the mock provider and temporary SQLite fixtures.
- Keep the repository’s existing `webnovel_studio.db` untouched during migration tests; use copied temporary database files.

## Baseline commands

From the repository root:

```powershell
npm test
npx tsc --noEmit
```

The integration suite now includes tagged candidate/commit tests and focused safety regressions. Review assertions and known gaps rather than treating a test count as complete acceptance.

## Cumulative slice checks

Run the full suite after each slice. Focused tags identify the new boundary while earlier tags remain cumulative:

```powershell
npm test -- tests/integration/workflow.test.ts -t "phase-0a"
npm test -- tests/integration/workflow.test.ts -t "phase-0b"
npm test -- tests/integration/workflow.test.ts -t "phase-0c"
npm test -- tests/integration/workflow.test.ts -t "phase-0d"
npm test -- tests/integration/workflow.test.ts -t "phase-0e"
npm test
npx tsc --noEmit
npx playwright install chromium
npm run test:browser
npm run build
npm run test:package
```

Vitest's `-t` filters by test name. The exact tags are defined in `tests/helpers/workflow-tags.ts`; original test numbers remain visible in the integration test names.

## Manual validation path after US6

1. Create/load one mock-provider project fixture.
2. Create a chapter workspace with no committed plan.
3. Generate 2–3 beat candidates; verify a new source run and no authority mutation.
4. Edit beats/pin threads in the working plan; verify reload restores the working copy without a revision row.
5. Commit the plan; verify exactly one active plan revision.
6. Generate a full-chapter candidate; inspect the frozen context receipt and included/dropped sources.
7. Edit working prose and save; verify a child draft revision and an audit bound to that revision.
8. Run L1; correct or waive blockers; verify approval rejects stale or partial revisions.
9. Settle with analyzer output or manual fallback; accept an actual summary and decide critical proposals.
10. Continue; verify the next chapter uses the accepted actual summary and returns orthogonal workflow facets.

## Contract references

- [HTTP/API contract](contracts/http-api.md)
- [Workflow-state contract](contracts/workflow-state.md)
- [Workflow-boundary contract](contracts/workflow-boundaries.md)
- [Data model](data-model.md)
- Readiness mapping in [spec.md](spec.md#readiness-test-traceability)

## Acceptance checkpoints

- **US1**: Tests 21 and 23 pass; migration errors never open partial projects.
- **US2**: Tests 1, 2, 12, 16, 19, 22, and 24 pass; no broad UI is present in this slice.
- **US3**: Tests 7, 13, 25, 26, and 27 pass; cancellation and CLI failure remain partial/unapprovable.
- **US4**: Tests 4 and 5 pass; approval is exact-revision and exact-input bound.
- **US5**: Tests 9, 10, 18, 20, 28, and 29 pass; Continue is settlement/continuity gated.
- **US6–US10**: Use the corresponding tags and retain all earlier passes.
