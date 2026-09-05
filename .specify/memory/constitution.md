<!--
Sync Impact Report
- Version change: 1.0.0 → 1.0.1 (status wording clarification, 2026-09-05)
- Modified principles: II and IV now distinguish implemented contracts from the historical baseline
- Added sections: none
- Removed sections: none
- Follow-up TODOs: none
-->

# WebnovelStudio V2 Constitution

## Core Principles

### I. Radical Simplicity
The simplest code that solves the actual problem wins. A SQLite query and an
async function MUST be preferred over event-sourced outboxes, lease recovery,
intent state machines, distributed queues, multi-instance lockfiles, desktop
wrappers, or telemetry. Do not introduce Effect, a second provider/orchestration
framework, or a second stack. Complexity MUST be justified by a proven need, not
by future-proofing.

### II. Choice-First Authority
Generation produces candidates. The author/caller selects, ranks, combines, or
edits before anything becomes canon. Target authority, candidate, audit, and
settlement semantics live in `UX_WORKFLOW.md`; verify the relevant source and
tests before extending a route. Preserve candidate/commit boundaries and do not
reintroduce mutation-first generation.

### III. Mock-First, Inspectable, Fail-Soft
Every feature MUST work with the mock provider and `npm test` without live API
keys or installed CLIs. Persistence MUST stay inspectable (SQLite or readable
JSON/Markdown). LLM/CLI errors MUST return clean messages and allow retries.
Hidden state hashes and freeze-on-error machinery are forbidden.

### IV. Backend-First and UI-Agnostic
Domain logic and HTTP APIs are the product core. UX stays decoupled so
interfaces can change without rewriting the engine. V2 includes the Studio,
Setup, Desk, Ledger, Reader, and model picker. Preserve the `UX_WORKFLOW.md`
Phase 0A–0E tests when extending these surfaces; work in bounded slices rather
than assigning an entire phase as one task.

### V. Honest Documentation
Do not describe target UX, persistence, audit, or authority semantics as if they
shipped. `README.md` describes current capabilities only. Do not implement a
`SPEC.md` paragraph that `UX_WORKFLOW.md` forbids. Where those two conflict on
product behavior, `UX_WORKFLOW.md` wins; where they conflict on engineering
constraints (no Effect, no intent state machines, radical simplicity),
`AGENTS.md` wins.

## Documentation Authority

When documents disagree, this order MUST win:

1. `AGENTS.md` — engineering constraints and repository operating rules.
2. `UX_WORKFLOW.md` — target product and backend contract.
3. Source and tests — current implemented behavior.
4. `README.md` — current user-visible capabilities only.
5. `SPEC.md` — stable technology and domain baseline.

This constitution restates those rules for Spec Kit commands. It MUST NOT
override that order.

## Implementation Workflow

- Runtime: Node.js, TypeScript (`"type": "module"`). HTTP: Express. Database:
  SQLite via `node:sqlite`. Validation: Zod. Tests: Vitest.
- LLM access goes through the existing `ModelProvider` adapters. Do not add a
  parallel provider layer.
- Codex defaults remain Luna + Max + Fast unless the user explicitly picks
  something else.
- Extend existing modules under `src/core/` and `src/server/`. Do not restart
  the stack.
- Before claiming a change works, run `npm test` and `npx tsc --noEmit`.
- Spec Kit feature specs live under `specs/` and MUST NOT be treated as having
  shipped product behavior.

## Governance

Amendments to this constitution require an explicit update to
`.specify/memory/constitution.md`, a semantic version bump, and alignment with
`AGENTS.md` / `UX_WORKFLOW.md`. If a Spec Kit artifact disagrees with those
files, those files win and the artifact MUST be corrected.

- MAJOR: remove or redefine a principle in a backward-incompatible way.
- MINOR: add a principle or materially expand guidance.
- PATCH: clarification, wording, or non-semantic refinement.

Reviews MUST reject work that reintroduces forbidden orchestration, treats
target UX as shipped, skips mock-provider tests, or starts broad UI before
Phase 0A–0E.

**Version**: 1.0.1 | **Ratified**: 2026-08-17 | **Last Amended**: 2026-09-05
