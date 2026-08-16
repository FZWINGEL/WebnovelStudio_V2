# WebnovelStudio V2 — UX Workflow Specification (UX_WORKFLOW.md)

**Status:** Product direction approved. This file is the implementation contract. The current backend does **not** yet satisfy these invariants; do not wire UI to the existing generate/approve routes as if it did.

**Checked against:** `src/db/schema.sql`, `src/db/client.ts`, `src/server/routes/*`, `src/core/outline/arc.planner.ts`, `src/core/outline/beat.generator.ts`, `src/core/terms/termbase.manager.ts`, `src/core/story/bible.manager.ts`, `src/core/draft/chapter.drafter.ts`, `src/core/draft/revision.engine.ts`, `src/core/audit/*`, `src/core/sync/canon.sync.ts`, `src/core/context/context.compiler.ts`, `src/core/canon/canon.manager.ts`, `src/core/export/*`, `src/db/repositories/{option,chapter,plot,canon,project}.repo.ts`, `src/server/sse.ts`, `tests/integration/workflow.test.ts` (source-level review, 2026-08-15), and cross-checked against `AGENTS.md` (§0). `npm test` (59 tests, 12 files) and `npx tsc --noEmit` both pass on the pre-Phase-0 tree — a green suite is not evidence that the invariants below hold, because the suite asserts the old mutation-first pipeline (§9.2).

**Research posture:** `Research/RESEARCH.md` is a curated convenience-sample synthesis, not a measured prose-quality result. Per-repository report artifacts linked from that file are not in the committed tree. Treat research conclusions as **architecture hypotheses for the 20-chapter experiment**, not as proven literary outcomes. See §15.

---

## 0. Relationship to AGENTS.md

`AGENTS.md` is the operating guide for this repository; this file is the UX implementation contract. They conflict in one place, and the conflict is named here rather than resolved silently.

`AGENTS.md` §2 lists “25 database migrations with hash chains … live-run intent state machines” among the V1 excesses that motivated V2, and §7.3 says “No Effect, outboxes, or intent state machines.” The §1.1 invariants cannot be enforced without some durable state: L1 cannot bind to an exact text without naming that text, and Stop cannot be honest without a row recording what was cancelled. So this contract adds tables. It does not get to add them quietly.

Every structure below is justified by an invariant it enforces **and** a §16 test that proves it. Anything that failed both was cut.

| New structure | Phase | Forced by | Proven by |
|---|---|---|---|
| `generation_runs` + in-process abort map (§8.5) | 0 | Inv. 5, 6 | tests 7, 11 |
| `context_receipts` (§8.5) | 0 | Inv. 3 | test 17 |
| `chapter_drafts` revision columns (§8.3) | 0 | Inv. 2, 6, 7 | tests 4, 13 |
| `audit_runs` · `audit_findings` · `finding_waivers` (§8.6) | 0 | Inv. 4, 7 | tests 4, 5, 6 |
| `settlement_proposals` (§8.7) | 0 | Inv. 1, 8 | tests 9, 10 |
| `authoritative_revisions` + active pointers (§8.2) | 0 | Inv. 1, §14 | tests 2, 12, 19 |
| `generation_batches` + option status and lineage (§8.1) | 2 | Inv. 2 | tests 3, 14 |
| `draft_segments` (§8.4) | 4 | Inv. 2 | test 8 |

**Cut:** a `user_decisions` audit log. Every decision the UX reads back is already recorded by `generation_options.status` / `committed_at`, `finding_waivers`, and `settlement_proposals.decision`. `focused` and `shortlisted` are transient UI state that no surface reloads.

Three clarifications on the specific patterns `AGENTS.md` rejects:

- **No hash chains.** `content_hash`, `prose_hash`, `input_hash`, and the two revision-set hashes are content fingerprints, each consumed by exactly one equality check: are the inputs this run inspected still the current inputs? Nothing verifies a chain of them, and no row's validity depends on a predecessor's hash. `authoritative_revisions.parent_revision_id` is a readability pointer to the prior payload, not a verification link. If a cheaper comparison proves sufficient in Phase 0 — a per-project revision counter, or comparing the revision ids the receipt already lists in `sources_json` — prefer it and delete the hash columns.
- **No intent state machine.** `generation_runs.status` is a status column written at three points: start, terminal outcome, and a startup sweep for orphans. It is not a lifecycle engine with transition tables, leases, or recovery protocols. The column this document previously called `frozen_intent` is named `frozen_request` throughout, so the V1 pattern is not invited back by its own name.
- **One migration step, not a migration culture.** The repository has no migration facility at all today (§13, Phase 0). Phase 0 adds one ordered runner because it must; it does not license a migration per change afterwards.

Where a Phase 0 task can be met by a simpler mechanism than the one specified here, `AGENTS.md` §2 wins, and this file should be corrected to match what shipped.

---

## 1. The two problems, and the one workflow that solves both

Across the inspected systems, the strongest recurring **operational** pattern was making intermediate artifacts cheap to reject and authoritative changes explicit. That is an architecture hypothesis for V2’s 20-chapter experiment, not yet a measured prose-quality result. Ease still comes from one screen, repeated: staged wizards are pleasant once and miserable four hundred times.

V2’s UX is one repeated verb — **propose → inspect → commit** — applied at every stage, hosted in three primary surfaces: a setup flow, a daily-driver desk, and a review ledger.

Retain, unchanged in intent:

1. A single **Chapter Desk** as the steady-state workspace.
2. Beats above prose.
3. Context, Audit, Canon, and Threads as evidence tabs.
4. Individual acceptance of canon and thread proposals.
5. Derived export from approved prose rather than a second manuscript copy.
6. No autopilot until the manual chapter loop has survived the 20-chapter experiment.

### 1.1 Non-negotiable UX invariants

1. **Nothing becomes canon without an explicit human commit.** Not facts, not relationships, not thread status, not terminology, not chapter summaries. Generation may update run/candidate metadata and a coarse derived workflow status, but it may never call `createArc`, write generated chapter content through `updateChapter`, call `addTerm`, or perform an equivalent authoritative content mutation directly.
2. **Every successful authoring generation—and every failed or cancelled authoring run that emitted content—produces a durable candidate.** Every attempt produces a durable run record. High-leverage planning stages (premise, characters, world, term candidates, arcs, beat sheets) default to multiple alternatives. Repeated runs accumulate alternatives without overwriting earlier work. Audits instead produce durable runs/findings. Automatically generating multiple 2,000–3,500-word chapters is not required.
3. **The author can inspect the exact application-authored messages, context sources, provider options, and omissions sent through V2.** CLI tools and providers may apply internal wrappers that V2 cannot observe. Do not promise “exactly what the model was told.”
4. **Running L1 is unskippable.** Blocking findings require either correction or a deliberate waiver with a reason. Locked-term violations are blockers. Generic AI-cliché matches are configurable warnings, not universal hard failures. Dead-character and possession contradictions are deterministic blockers only where the relevant state is structured and unambiguous. L2 is advisory and evidence-bearing when run; `not_run` / `unavailable` / `failed` is never presented as `passed`.
5. **A stop button aborts the provider request.** A UI-only stop flag is a lie and keeps billing.
6. **A failed or cancelled run can never finalize text.** Partials are candidates.
7. **Unresolved quality debt stays visible** rather than disappearing into an accepted draft.
8. **Continue requires continuity-critical settlement.** The next chapter must not compile until it has an accepted actual chapter summary and every proposed death, status, location, power, possession, time, identity, and thread-resolution change has either been applied or explicitly rejected against a still-defined prior state. Continuity-critical proposals cannot be deferred; rejecting a summary requires editing or generating a replacement and accepting it.

---

## 2. Surface map

```
┌──────────────────────────────────────────────────────────────────────┐
│  Project rail (switch novel)                        [model] [traits] │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│   Surface 1: STORY SETUP        once per project, revisitable        │
│   Surface 2: CHAPTER DESK       ~95% of session time                 │
│   Surface 3: REVIEW LEDGER      a few visits per session             │
│   Surface 4: READER / EXPORT    read-through and publish             │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

The existing model picker and traits controls stay exactly where they are — a top-right pair available from every surface, so model choice is never buried inside a generation dialog.

---

## 3. Surface 1 — Story Setup (option boards)

Choice-first from the very first click. Setup is a sequence of **option boards**, all identical in shape, so the author learns one interaction and reuses it.

**Do not ship this surface against the current generate routes.** Premise, character, and world already persist candidates in `generation_options`, but the option model cannot represent batches, multi-commit, or discarded history (§9.2). Arc, outline, and term extraction currently write authoritative rows on generate (§9.1). Story Setup is Phase 2: Phase 0 closes the arc / outline / term direct-write gaps, and Phase 2 itself adds the option-model gaps (§8.1) before any board renders.

### 3.1 Board anatomy

```
┌─ Premise ───────────────────────────────── [Regenerate Alt+R] [Skip] ─┐
│                                                                       │
│  Alt+1 ┌─────────────┐  Alt+2 ┌─────────────┐  Alt+3 ┌─────────────┐  │
│        │ Title       │        │ Title       │        │ Title       │  │
│        │ 2-line hook │        │ 2-line hook │        │ 2-line hook │  │
│        │ ─────────   │        │ ─────────   │        │ ─────────   │  │
│        │ themes·tone │        │ themes·tone │        │ themes·tone │  │
│        │ [Edit][Mrg] │        │ [Edit][Mrg] │        │ [Edit][Mrg] │  │
│        └─────────────┘        └─────────────┘        └─────────────┘  │
│                                                                       │
│  Seed / steer:  [_______________________________________]             │
│  Commit: Ctrl/⌘+Enter                                                 │
└───────────────────────────────────────────────────────────────────────┘
```

Every card supports: **focus/select**, **edit** (open the payload as a form, commit the edited descendant), **merge** (mark 2+ cards, produce a combined candidate with parent ids), and **discard**. Regenerate appends a new **batch**; previous batches remain inspectable. Comparing across batches is how authors find the premise they actually want.

Do not overload a single `is_selected` flag to mean highlighted, shortlisted, accepted, and committed. Those are different states (§9.2).

### 3.2 Board sequence

| Board | Intended operations | Current source (do not treat as ready) |
|---|---|---|
| Premise / story bible | generate candidate batch → inspect / edit / merge / discard → explicit commit | `generatePremiseOptions` writes `generation_options` then `clearOptions` on regenerate (destroys prior batches, including the committed row). Commit exists. Phase 0 retains the committed row (test 22); batches wait for Phase 2. |
| Characters | same; **independent multi-commit** from one batch | Generate persists options. `selectOption()` clears every other selection in the same stage/reference, which conflicts with multi-select. |
| World & power system | same | Same option-table limitations as characters. |
| Termbase | generate candidates; show `forbidden_substitutions` prominently | **`autoExtractTerms()` immediately `addTerm`s.** No candidate boundary. |
| Arc skeleton | generate candidates; arcs only, not 400 chapters | **`ArcPlanner.planArcs()` immediately `createArc`s.** No candidate boundary. |
| Plot threads / reader promises | generate candidate threads; set `target_resolution_chapter` per thread | **Nothing in the tree creates a thread.** `PlotRepository` exposes `createThread` / `updateThread`; no route, service, or generator calls either (§9.1). Minimal CRUD lands in Phase 0 so the ledger, settlement, and proposals have something to operate on. |

Chapters are outlined on demand from the Chapter Desk, not during setup.

### 3.3 Setup exit condition

Setup is “done” when the project has an active bible, ≥1 protagonist, a power ladder, a locked termbase, and arc 1. The UI states this as a five-item checklist, not a progress bar, and lets the author enter the Chapter Desk early with warnings rather than blocking.

---

## 4. Surface 2 — Chapter Desk (the daily driver)

One screen, three panes, **conceptually stable** positions. The author should be able to write chapter 240 without navigating anywhere. “Fixed” means the spine, workbench, and evidence always occupy the same roles — not fixed pixel widths.

```
┌── SPINE ─────────┬── WORKBENCH ───────────────────┬── EVIDENCE ─────────┐
│ Arc 3: Sect War  │  BEATS                          │ [Context][Audit]    │
│  ▸ 238 settled   │  1 ▸ Arrival at the furnace     │ [Canon][Threads]    │
│  ▸ 239 settled   │  2 ▸ Elder Mo's demand          │                     │
│  ▸ 240 drafting ●│  3 ▸ Qi backlash                │ Included sources    │
│    241 outlined  │  4 ▸ Hook: the sealed name      │  · bible v3         │
│                  │  ────────────────────────────── │  · accepted summ.   │
│ THREADS          │  PROSE           1,840 / 2,000  │  · prose tail 400w  │
│ ⚠ Sealed name    │                                 │  · 3 entities       │
│   due by 235     │  The furnace hall stank of ...  │  · 7 of 84 terms    │
│ ● Mo's debt      │  ...                            │  · 2 open threads   │
│   open · ch 210  │                                 │ Est. 6,120 tokens   │
│ ✓ Bone token     │  [Stop] [Generate draft]        │ Dropped: 1 summary  │
│   resolved 236   │                                 │ [Show V2 messages]  │
└──────────────────┴────────────────────────────────┴─────────────────────┘
```

### 4.1 Layout, responsive behavior, and accessibility

Stable pane roles are appropriate for a Windows desktop daily-driver. Specify degradation, do not replace the three-pane design:

- Resizable pane widths; persist layout preferences.
- Collapse the Evidence pane below a width threshold (and at 1366×768 / 200% browser zoom); restore it from a visible toggle.
- A prose focus mode that hides spine and evidence without discarding their state.
- Keyboard focus order: spine → beats → prose → evidence tabs → pane chrome.
- Status is never color-only (pill text + icon).
- Screen-reader labels for findings, thread states, and generation status.
- Focus restoration after candidate dialogs and regeneration.
- Reduced-motion: no token-stream animation; updates are textual.

### 4.2 Left pane — the spine

**Do not drive the status pill straight from `chapters.status`.** That column is too coarse (`outlined` · `drafting` · `audited` · `approved`). The audit route does not even set `audited`; approval jumps to `approved`. Real workflow state includes generating, partial, cancelled, draft ready, audit required, hard-blocked, audit unavailable, repair candidate, approved with debt, settlement pending, approved and settled, and stale-because-beats-or-canon-changed.

Keep `chapters.status` as a coarse persistence hint. Derive presentation state from chapter + latest draft + generation run + latest audit + waivers + settlement proposals, e.g. `GET /chapters/:id/workflow-state` returning one stable UI state plus the reasons behind it.

**Thread ledger** below, from `plot_threads`. Three states matter visually: **overdue** (⚠, when `target_resolution_chapter` < current chapter and status is not `resolved`), **open/progressing** (●), and recently **resolved** (✓, kept briefly for satisfaction and sanity-checking). Overdue-thread warnings are a high-leverage continuity mechanism for serial fiction; they are not claimed as “the single highest-value widget” without user testing.

`plot_threads` is unreachable in the current tree — no code path creates a row (§9.1) — so this ledger renders an empty list until Phase 0 adds thread origination.

Clicking a thread pins it into the chapter’s `active_plot_thread_ids`. That steers payoff without writing prompt instructions.

### 4.3 Center pane — beats above prose

Beats are editable rows (`chapters.beats`), each with instruction, expected characters, and target words.

- **Beats are generated as candidates.** 2–3 alternative beat sheets for the chapter. Regeneration must not overwrite an accepted plan. Phase 1 does this on plain `generation_options` rows for the chapter, not the Phase 2 option board (§13).
- **Hand-edited beats are first-class**, not a fallback.
- Word count tracks against `target_word_count` live, colored against the L1 bounds so the author sees a gate failure coming.
- **Stop** is always visible while streaming, must abort the provider request, and is a dedicated control. Esc does not cancel an expensive run (§12).

**Beat-scoped regeneration and “prose segmented by beat” are Missing, not Partial.** Today each draft is one `prose` string. `draftBeatByBeat` concatenates into `accumulatedProse` and persists only the final combined string, with no beat-to-prose mapping, segment id, source run, or replacement lineage. Each beat is sent only the accumulated preceding prose, the current beat instruction, and expected characters — **not** the complete compiled user context. Until an explicit segment representation exists (§8.4), the workbench shows a single prose document under the beat list. “Regenerate beat 3” is not offered.

When Phase 4 lands, a beat regeneration produces a **replacement candidate**, not an in-place splice:

```
existing segment
    → generate replacement candidate (frozen context receipt, previous accepted tail, current beat, following-beat transition)
    → focused diff + transition context
    → accept replacement
    → new assembled draft revision
    → invalidate prior audit
```

### 4.4 Right pane — the evidence pane

Four tabs. This pane is the difference between a trustworthy tool and a black box.

**Context** — inspect the compiled packet as a source list with per-section estimates, an explicit **Dropped** list, knowledge scope, and “Show V2 messages” (application-authored system/user text, provider options, omissions). A diff against the previous draft’s context receipt is more useful than one giant raw prompt alone. Each receipt is immutable and attributable (§10).

**Audit** — L1 findings first (hard, deterministic, bound to a draft revision and the authoritative rules/state it inspected), then L2 findings (Phase 3 onward; advisory, each with a quoted span, severity, and a distinct status: `not_run` · `passed` · `issues_found` · `unavailable` · `failed`). Clicking a finding scrolls and highlights the offending prose. One “Repair” offer per draft, bounded; if repair fails, the finding stays. Repair output is a candidate revision, not an in-place overwrite.

**Canon** — proposals extracted from the current draft, each with the sentence that justified it. Accept/reject individually. Never a bulk accept.

**Threads** — proposed thread status changes (opened, progressed, resolved, dropped) with the same evidence-and-commit treatment.

---

## 5. The chapter loop

Nine steps; Continue is a step, not a footer. Each produces a persisted artifact. Prose approval and canon mutation are separate acts. The loop does not end at “approve draft.”

```
CHAPTER INTENT
  Generate / edit beat alternatives
  → explicitly commit one plan revision

CONTEXT RECEIPT
  Compile bounded sources
  → inspect included, dropped, and knowledge-scoped material
  → freeze receipt for this run

DRAFT CANDIDATE
  Generate full chapter (Phase 1) or beat segments (Phase 4)
  → stream with real cancellation
  → preserve partial only as candidate

REVISION
  Hand-edit or create bounded replacement candidates
  → every accepted change creates a new draft revision

L1
  Run deterministic checks on the exact revision
  → fix or explicitly waive blockers

L2 (Phase 3 onward)
  Evidence-bearing advisory review
  → optional single repair candidate
  → not run / unavailable / failed is never passed

APPROVE PROSE
  Atomically select the approved draft revision

SETTLE CHAPTER
  Accept actual summary and continuity-critical state proposals
  → defer only noncritical proposals/debt

CONTINUE
  Open the next chapter against settled state
```

| # | Step | Author action | Gate |
|---|---|---|---|
| 1 | **Plan** | Pick or splice a beat sheet; edit freely; commit one plan revision | Regeneration never overwrites an accepted plan |
| 2 | **Context receipt** | Inspect included / dropped / scoped sources; freeze | Stale-input check against plan + canon revisions |
| 3 | **Draft** | Stream full chapter (later: segments) | Partial ⇒ candidate only; cancel reaches the provider |
| 4 | **Revise** | Hand-edit or bounded replacement candidates | Each accepted change ⇒ new draft revision |
| 5 | **Gate (L1)** | Read findings; fix or waive with a reason | **Running L1 is unskippable.** Blockers: locked-term substitutions; structured dead-character / possession contradictions. Warnings by default: word-count band, cliché list |
| 6 | **Review (L2, Phase 3 onward)** | Read evidence; optionally accept one repair candidate | Advisory; `not_run`/`unavailable`/`failed` never counts as `passed` |
| 7 | **Approve prose** | Approve this revision | Domain service: `approveDraft(draftId, expectedRevision, waiverIds)` — see §11 |
| 8 | **Settle** | Accept actual summary + continuity-critical proposals | Continue is blocked until critical items are decided |
| 9 | **Continue** | Move to the next chapter | Pre-loaded beat board; requires settlement to be complete |

After settlement the **Continue** affordance opens the next chapter with its beat board pre-loaded. That is the ease multiplier: the steady state should feel like repeating the same loop, not navigating a wizard.

### 5.1 Settlement

The existing context compiler uses preceding chapters’ `summary` and `cliffhanger_hook`. That `summary` originates in the generated outline and may describe what was supposed to happen rather than what the approved prose contains. It does not use an accepted post-write summary or prose tail.

After approving a chapter, persist **proposals** (not silent writes) for:

- an **actual chapter summary**, distinct from the planned outline summary;
- character state changes;
- power-level and inventory changes;
- newly introduced entities;
- timeline progression;
- opened, progressed, resolved, or dropped threads;
- new or changed terminology;
- the approved chapter’s final hook.

Classify proposals:

- **Continuity-critical:** death, status, location, power, possession, time, identity, thread resolution, chapter summary. `Continue` requires a decision on each.
- **Deferrable:** low-confidence lore enrichment, optional glossary suggestions, stylistic debt. These may remain in the Review Ledger.

The Review Ledger is suitable for deferrable decisions between chapters or in batches. Continuity-critical facts (breakthrough, death, item changing hands) cannot wait in a batch inbox until chapter 18 if chapter 13 needs them. The settlement service rejects `deferred` for continuity-critical proposals. A rejected critical proposal means “retain the named prior authoritative state”; it is valid only when that prior state exists. A summary has no such fallback after approval: rejection keeps settlement incomplete until a replacement summary is accepted.

**What the gate proves, and what it does not.** Settlement proves that every change the analyzer *surfaced* was decided. It cannot prove that every change the prose *contains* was surfaced: proposals come from an LLM analyzer whose recall is unmeasured, so a death it fails to extract passes `Continue` silently. Treat this the way §10 treats context receipts — precision, not omniscience. The 20-chapter experiment (§15, test 15) is where extraction recall gets its first evidence; until then the Canon and Threads tabs keep the approved prose one click away so the author can catch what the analyzer missed.

### 5.2 L1 is where register is actually protected

Terminology drift is exactly what an LLM reviewer waves through and a string comparison catches. `termbase.forbidden_substitutions` must **fail closed**. Cliché matches are heuristic and can flag intentional prose — configurable warnings, recorded as debt if accepted, not universal hard failures.

Current L1 is narrower and softer than a quality gate: word-count is effectively −25% / +35% (the code comment above those constants still claims ±20% and should die with the change), low count is a warning, over-length is info, clichés are warnings, only forbidden substitutions are critical, and beat coverage, chapter ordering, thread deadlines, and dead-character contradictions are not implemented. The UX may describe the intended gate; the implementation must catch up in Phase 0/3 rather than pretending the current auditor already is that gate.

This is also why **every revision must be re-audited before it can be approved.** `RevisionEngine.revisePassage` takes only the selected text and an action; it receives no project or chapter id, so it structurally cannot consult the termbase and can reintroduce a forbidden substitution into prose that already passed L1. The approval service closes that hole by binding L1 to an exact revision (§11), not by trusting the reviser.

---

## 6. Surface 3 — Review Ledger

An inbox for **deferrable** proposal decisions and quality debt. Continuity-critical items are decided on the Chapter Desk before Continue.

- **Canon / thread proposals** awaiting decision, grouped by source chapter, each with quoted evidence, source draft id, confidence, decision status, and a diff against the current entity record. Individual accept/reject only.
- **Quality debt:** L1/L2 findings the author waived, grouped by chapter and severity, each with a reason. This list existing at all is what stops slow decay across 200 chapters.
- **Run history:** generation runs with status, stage, frozen request, model receipt, token usage, and error. Phase 3 presents interrupted runs read-only. Phase 4 adds **Resume**, which creates a linked replacement run using the original frozen request and context receipt; it does not pretend to continue an HTTP/CLI stream that died with the process.

---

## 7. Surface 4 — Reader / Export

A distraction-free continuous read of **approved** prose (the fastest quality check any author has), with per-chapter jump-to-edit. Export stays derived: `GET /projects/:id/export` supports Markdown / TXT / HTML and `GET /chapters/:id/export` currently supports Markdown. Never a separate stored copy of the manuscript.

The existing exporters are not safe for this contract: when `approved_draft_id` is null, all three fall back to `listDraftsForChapter(...)[0]`, and that list is ordered `version DESC` — so the fallback is the **newest** draft, not the earliest one. That is worse than an old-draft leak: it ships the most recent unapproved text, which after Phase 0 can be a partial from a cancelled run. Phase 0 removes the fallback entirely. A single-chapter export without an approved draft returns `409`. A project export also returns `409` if any chapter is unapproved unless the caller explicitly requests `?partial=true`; partial export omits unapproved chapters and reports which chapter numbers were omitted.

The Reader / Export surface is delivered in Phase 5 (§13); approved-only API safety is corrected in Phase 0. Neither is a substitute for settlement or audits.

---

## 8. Corrected core data boundaries

Every generative planning action has two operations:

```
generate candidate batch
        ↓
inspect / edit / merge / discard
        ↓
explicit commit mutation
```

At minimum, candidate/commit boundaries exist for: arc plans; chapter outlines and beat sheets; extracted termbase entries; prose revisions; chapter-derived summaries; thread updates.

### 8.1 Minimal option model (Phase 2)

`generation_options` cannot support the documented boards. There is no batch identity; each generated set restarts `option_index` at zero; listing orders only by `option_index`; `selectOption()` clears every other selection in the same stage/reference.

This lands in **Phase 2**, with the boards that need it, rather than in Phase 0 — nothing in the Phase 1 vertical slice reads a batch. Phase 2 must not render a board until this model is in place.

The deferred work is batches, `status`, lineage, and non-exclusive commit. The destructive delete is not deferred. `POST /projects/:id/bible/generate` is live, and the current integration test already calls `generatePremiseOptions`, which runs `clearOptions`. That method's comment says “unselected,” but the implementation deletes every premise row, including the one `commitPremiseOption` marked `is_selected`. `authoritative_revisions` has no `story_bible` target type, so that row is the bible’s only provenance. Phase 0 filters the delete so a committed option is retained; it does not add `generation_batches` to do it. Until Phase 2, regenerate may still wipe uncommitted rows and will not mark them `superseded`. Test 22 covers the floor; test 14 covers the Phase 2 behavior.

Keep it small:

```
generation_batches
- id
- project_id
- stage
- reference_id
- run_id
- created_at

generation_options
- ...existing columns...
- batch_id
- status             active | superseded | discarded | committed
- parent_option_ids
- committed_at
```

There is no separate decision log. `status` plus `committed_at` records what happened to a candidate, `finding_waivers` (§8.6) records waived debt, and `settlement_proposals.decision` (§8.7) records accept/reject/defer. `focused` and `shortlisted` are transient UI state that no surface reloads, and persisting them would be a second, overlapping record of events already stored (§0).

**Commit and regenerate must never delete.** `clearOptions` today deletes every row for a stage, including the one that was already committed, so regenerating premises destroys the provenance of the active story bible. Phase 0 implements the committed-row retention above. Phase 2 then marks prior active, uncommitted options `superseded`; committed and explicitly discarded options retain their state. Only an explicit project delete removes option rows.

### 8.2 Authoritative revisions and planned vs accepted chapter summary

Candidate history is not authoritative history. A committed option cannot be the only surviving copy of the prior entity because canon can also change through manual edits and chapter settlement. Use one small append-only revision table, with JSON payloads validated by the existing domain schemas:

```
authoritative_revisions
- id
- project_id
- target_type          story_arc | canon_entity | term | plot_thread | chapter_plan | chapter_summary
- target_id            stable arc/entity/term/chapter id
- parent_revision_id
- payload
- source_option_id
- source_proposal_id
- created_at
```

The stable `story_arcs`, `canon_entities`, `termbase`, and `plot_threads` rows gain `active_revision_id`. `chapters` gains `active_plan_revision_id` and `accepted_summary_revision_id`. Existing typed columns may remain as query-friendly projections, but the commit service inserts an immutable revision and updates the projection plus active pointer in one transaction. It never overwrites the only copy of a prior payload.

**Every writer goes through that service**, not only candidate commits and settlement. The manual CRUD routes (§9.1) write the same authoritative rows from a request body: a hand edit through `PUT /canon/:id` must leave a revision behind exactly as a settlement commit does, and the delete routes must retire the active pointer instead of issuing `DELETE FROM`. A revision model that only generation respects does not satisfy §14.

The Phase 0 migration seeds one revision from every existing authoritative row. The repository has no migration facility at all today — see §13, where adding one is the first Phase 0 task.

A `chapter_plan` payload owns title, **planned** summary, POV, target word count, tension, hook intent, beats, key events, and active entity/thread ids. Hand editing or committing a different beat sheet creates a child plan revision; outline regeneration only creates candidates.

A `chapter_summary` payload owns the **accepted post-write summary** and actual final hook, and names its source draft. Accepting settlement creates that revision and updates `chapters.accepted_summary_revision_id`. The context compiler reads accepted summaries from settled preceding chapters and never substitutes the active plan's planned summary. `chapters.summary` may remain temporarily as the projected planned summary for compatibility, but it is not post-write continuity.

### 8.3 Draft revision identity

The `expectedRevision` argument in §11 and the stale-draft test (§16 test 4) need a revision to be a nameable thing. `chapter_drafts` currently has `version` and nothing else: no content hash, no parent, no updated timestamp, and no route that persists an edited prose body at all.

A **revision is a new immutable `chapter_drafts` row**, never an update of an existing one:

```
chapter_drafts
- ...existing columns...
- parent_draft_id      the revision this one was derived from
- content_hash         hash of prose; identifies the exact text L1 ran against
- origin               generated | hand_edited | repair | beat_replacement
- run_id               null for hand edits
- is_partial           cancelled or failed generations can never be approved
```

Hand-editing prose therefore needs an endpoint (`POST /drafts/:id/revisions`) that writes a child row. Approval stores the approved revision id on the chapter; earlier revisions stay readable.

### 8.4 Draft segments (Phase 4 only)

Smallest explicit representation — either a `draft_segments` table or a validated `segments_json` on an immutable draft revision:

```
id, draft_id, beat_id, sequence, prose, source_run_id, parent_segment_id
```

Until this exists, beat-scoped regeneration stays Missing.

### 8.5 Context receipts and generation runs

Every run references an immutable receipt. The initial authoring request freezes one receipt; a linked Phase 4 Resume deliberately reuses it so the replacement run cannot silently compile different context. The structured source list remains JSON because it is consumed as a unit and does not need relational joins:

```
context_receipts
- id
- project_id
- chapter_id
- plan_revision_id
- canon_revision_set_hash
- termbase_revision_set_hash
- sources_json              source ids/revisions, inclusion reason, scope, estimate,
                            included/dropped state, drop reason
- system_message
- user_message
- provider_options
- created_at

generation_runs
- id
- project_id
- stage
- reference_id
- context_receipt_id
- resumed_from_run_id
- frozen_request
- status                    queued | running | completed | failed | cancelled | interrupted
- provider
- model
- options
- token_usage
- error
- cancel_requested_at
- created_at
- completed_at
```

SQLite stores cancellation status, not an `AbortSignal`. The server keeps a small in-process `runId → AbortController` map and threads the signal through every HTTP adapter and CLI child process. Stop sets `cancel_requested_at`, aborts the controller/process, and persists only emitted text as a partial candidate. On process startup, orphaned `running` rows become `interrupted` — a one-pass sweep, not a recovery protocol (§0). Phase 4 Resume creates a new run linked by `resumed_from_run_id` and reuses the frozen request and receipt; no provider-level continuation is promised.

### 8.6 Audit findings and waivers

Audit results are currently one JSON blob in `chapter_drafts.audit_summary`, overwritten on every re-audit, with L1 and L2 issues merged into a single array. Nothing in that shape can answer “which blockers remain on this revision?” or “what did the author waive in chapter 137?”

```
audit_findings
- id
- audit_run_id
- draft_id             the exact revision audited
- layer                l1 | l2
- type
- severity             info | warning | blocker
- message
- quoted_span          required for l2
- suggested_fix
- created_at

audit_runs
- id, draft_id, layer, status    not_run | passed | issues_found | unavailable | failed
- input_hash
- prose_hash
- plan_revision_id
- canon_revision_set_hash
- termbase_revision_set_hash
- rule_set_version
- score, summary, error, created_at

finding_waivers
- id, finding_id, rationale, created_at
```

Every finding belongs to one run. “Current blockers” means findings from the latest completed L1 run whose `input_hash` still matches the prose plus plan, canon, termbase, and deterministic-rule inputs it inspected. Changing any of those inputs makes the run stale and requires L1 again before approval. This prevents a termbase change after audit from allowing newly forbidden text through an old pass.

Two further consequences the UI depends on: `AuditResult` must stop reducing L2 to a shared `passed` boolean (an `unavailable` L2 beside a passing L1 currently reports `passed: true`), and findings must keep their layer so the Audit tab can list L1 before L2 (§4.4). L2 is advisory: Phase 1 records `not_run`; Phase 3 attempts it and records `passed`, `issues_found`, `unavailable`, or `failed`.

### 8.7 Settlement proposals

Canon proposals are ephemeral JSON returned by `analyzeDraftForCanonUpdates`, and `apply-proposal` mutates canon straight from a request body. The current engine does **not** extract thread transitions. Phase 0 adds a focused `SettlementAnalyzer` in `src/core/sync/`: it may reuse `CanonSyncEngine` for entity candidates, but separately compares active plot threads and emits identified `thread_status` proposals. A `SettlementService` persists and applies all proposal kinds individually. Settlement (§5.1) and the Review Ledger (§6) use these rows:

```
settlement_proposals
- id
- project_id
- chapter_id
- source_draft_id
- kind          summary | character_state | power | inventory | new_entity |
                timeline | thread_status | term | hook
- criticality   continuity_critical | deferrable
- payload
- quoted_evidence      the sentence that justified it
- confidence
- decision      pending | accepted | rejected | deferred
- prior_revision_id       for updates to existing authoritative state
- resulting_revision_id
- decided_at
```

The service rejects `deferred` for `continuity_critical` rows. `Continue` requires: no pending critical rows; every rejected critical update names a valid unchanged `prior_revision_id` (a rejected proposed creation explicitly means no object is created); and `chapters.accepted_summary_revision_id` points to a summary sourced from the approved draft. Summary rejection therefore cannot complete settlement. `CanonProposalSchema` and the thread proposal schema gain the quoted-evidence field; a chapter-derived proposal without evidence cannot be accepted. Setup option commits use option lineage instead and do not require a prose quote.

---

## 9. Backend readiness (current source)

Setup and the chapter loop are **not** already served. The previous “Ready / renderer only” and “no new backend” claims were inaccurate.

### 9.1 Direct-write and destructive paths

The first group violates invariant 1: generation writes authoritative rows. The second group violates §14: manual routes overwrite or delete authoritative rows with no prior version left behind. Phase 0 has to close both, because a revision model that only generation respects is not a revision model.

| Location | What happens today |
|---|---|
| `ArcPlanner.planArcs()` | Inserts generated arcs into `story_arcs` via `createArc`. No candidate or selection boundary. `POST /projects/:id/arcs/generate`. |
| `BeatGenerator.generateChapterOutlines()` | Creates chapters, and **updates an existing chapter in place** when the same number exists — overwriting title, summary, beats, word target, hook, POV, and active entities before the author chooses. `POST /projects/:id/outline/generate`. |
| `TermbaseManager.autoExtractTerms()` | Immediately `addTerm` (create or update). `POST /projects/:id/termbase/extract`. |
| `POST /drafts/:id/approve` → `approveDraft()` | Marks the draft approved and sets chapter status without checking audit, revision freshness, L1, waivers, L2 status, or cancelled/partial generation. |
| `ConsistencyAuditor.auditDraft()` catch | On L2 throw/parse failure, returns the L1 result. If L1 passed, the combined audit can appear passed while L2 was unavailable. |
| `CanonSyncEngine.analyzeDraftForCanonUpdates` / `applyProposal` | Proposals are ephemeral JSON. `apply-proposal` mutates canon from a request body with no persisted accepted row. |
| `RevisionEngine.revisePassage` | Returns a string. No durable candidate revision, no audit invalidation, and no project/chapter id — it cannot consult the termbase it might violate. |
| `GET /chapters/:id/draft/stream` | Saves the draft after the provider finishes. No abort path. |
| `OptionRepository.selectOption` | Clears every other selection in the same stage/reference. Conflicts with independent multi-commit of characters. |
| `StoryBibleManager.generatePremiseOptions` | `clearOptions` then save. The delete is not limited to unselected rows despite the comment: the previously committed option is destroyed too, so the active bible loses its provenance. |
| `CanonManager.commitCharacterOption` / `commitWorldOption` | Commit is destructive on the **write** side: when an entity of the same name exists, it is overwritten in place via `updateEntity` with the whole candidate payload. No prior version survives, which violates §14. |
| `PUT /chapters/:id` | Merges an arbitrary request body, including `chapter_number`, `status`, and `approved_draft_id`. Acceptable for beat editing; must not remain the path that flips approval state. |
| `PUT /canon/:id` · `POST /projects/:id/canon` · `POST /projects/:id/termbase` | Manual authoring writes authoritative rows straight from a request body. `updateEntity` merges and `UPDATE`s in place; `addTerm` upserts. No prior version survives, so the §14 violation the commit path is being fixed for also arrives through the hand-edit door. |
| `DELETE /canon/:id` · `DELETE /termbase/:id` · `DELETE /chapters/:id` | Hard `DELETE FROM` on authoritative rows. No repository has a soft-delete or retired-pointer path, so a deleted entity takes its history with it. |

Premise / character / world generate-then-select **do** exist, and those three stages are the only current choice-first islands. They still lack batches, option lineage, non-exclusive selection, and a non-destructive commit.

**Nothing in the tree can create a plot thread.** `PlotRepository.createThread` and `updateThread` exist and have zero callers in `src/` or `tests/` — no route, no service, no generator. `BeatGenerator` asks the model for `active_plot_threads` per chapter and then discards the field: it resolves canon names to ids but never resolves or persists threads, and created chapters leave `active_plot_thread_ids` empty. So `plot_threads` is permanently empty, and the §4.2 ledger, the §4.4 Threads tab, §5.1 thread proposals, the §6 inbox, and test 9 all operate on a table no code path can fill. This is an absence rather than a violation, and it is the one gap that silently makes several documented surfaces render nothing at all.

`ChapterDrafter` also calls `updateChapter(..., { status: "drafting" })`. That coarse workflow metadata write is not an authoritative content mutation and remains allowed until derived workflow state replaces it. The rule above forbids generation from writing title, summaries, beats, canon, terms, arcs, approval pointers, or other authored state.

### 9.2 Capability table

| UX capability | Status | Missing piece |
|---|---|---|
| Option boards (premise, characters, world) | **Partial** | Renderer plus `generation_batches`, non-exclusive commit, discarded/committed status, and parent ids (§8.1, Phase 2). Not “no new backend.” |
| Arc / outline / term candidate boards | **Missing** | Split generate vs commit; stop `createArc` / `updateChapter` / `addTerm` from generate |
| Beat / prose candidate boards | **Partial** | `generation_options.stage` allows `beats` and `draft`; no batch identity; drafts accumulate as rows but outline regen overwrites the chapter plan |
| Beat-scoped regeneration / segmented prose | **Missing** | Segment representation, replacement candidates, frozen context per beat, audit invalidation |
| Context evidence pane | **Partial** | Compiler returns concatenated prompts and `chars/4` estimates. No source IDs, truncation list, knowledge scope, immutable receipt, or locale-aware tokens. Secrets are injected. Entire termbase is included. Previous prose and open threads are absent. Empty `active_canon_ids` silently falls back to the first five entities. System prompt hardcodes Qi / treasures / cultivation combat / sect politics. |
| Hand-edited prose as a revision | **Missing** | No endpoint persists edited prose. `POST /drafts/revise` returns a bare string and writes nothing; `chapter_drafts` has no parent, hash, or origin (§8.3). Loop step 4 has no backend at all. |
| Separable L1 / L2 audit result | **Missing** | `AuditResult` has one `passed` boolean and one merged `issues` array, re-audit overwrites `audit_summary`, and findings carry no layer. Needed by §4.4 ordering, §11 item 4, and §16 test 6 (§8.6). |
| Draft approval with gates | **Missing** | `approveDraft(draftId, expectedRevision, waiverIds)` domain service; atomic chapter pointer mutation |
| Chapter settlement | **Missing** | Planned vs accepted summary; persisted classified proposals; Continue blocked on critical items |
| Plot threads exist at all | **Missing** | `createThread` / `updateThread` have no callers; no route, service, or generator creates a thread, and `BeatGenerator` discards the `active_plot_threads` it asks for (§9.1). Thread CRUD plus outline-commit persistence of `active_plot_thread_ids` is a Phase 0 prerequisite for the ledger, settlement, and test 9 |
| Canon / thread proposal inbox | **Missing** | Persisted proposals with source draft, quoted evidence, decision status (§8.7). `GET /projects/:id/outline` exposes threads and `PUT /chapters/:id` can pin ids, but there is no thread proposal route, thread extractor, or evidence field on `CanonProposalSchema` |
| Non-destructive manual edits | **Missing** | `PUT /canon/:id`, `POST /projects/:id/termbase`, and the three `DELETE` routes overwrite or hard-delete authoritative rows (§9.1). They must route through the same commit service as candidate and settlement commits (§8.2) |
| Schema migration | **Missing** | `initializeSchema` only `exec`s `schema.sql`, which is entirely `CREATE TABLE IF NOT EXISTS`; there is no `ALTER TABLE` or version pragma anywhere in the tree. Phase 0 adds ~10 tables and ~12 columns on 6 existing tables — on an existing database none of the columns appear, and the failure surfaces at runtime rather than at `tsc` |
| Queryable quality debt | **Missing** | Audit findings as rows bound to a draft revision, plus waiver records (§8.6) |
| Working Stop | **Missing** | `generation_runs` + `AbortController` through every provider and CLI process; required before Phase 1 |
| Resume | **Missing** | Linked replacement run using the frozen request and receipt; Phase 4 |
| Approved-only export | **Missing** | Current Markdown/TXT/HTML exporters fall back to the newest draft (`listDraftsForChapter(...)[0]`, ordered `version DESC`) when no approved pointer exists; enforce §7 |
| Derived workflow state | **Missing** | `GET /chapters/:id/workflow-state` |
| Named stream events | Partial | `initSSE` already emits `error` and `done`. Rename `token` → `delta`, replace `completed`/`draft_saved`, and add `started`/`progress`/`warning`/`failed`/`cancelled` |

The existing happy-path integration test certifies the **old** workflow: direct term/arc/outline writes, approve through the repository, automatically apply the first canon proposal. It is not evidence that the new invariants hold.

---

## 10. Context receipts

The Context tab remains one of the strongest parts of the workflow. Promise precision, not omniscience.

Each generation run freezes an immutable receipt:

```
source record + revision
inclusion reason
priority
knowledge scope
estimated tokens/characters
included or dropped
drop reason
model / provider / options
originating run ID and linked run history
```

Knowledge scope — do not simply strip all secrets. Uncontrolled inclusion is the defect; writers may need some secrets for dramatic irony or omniscient narration:

- author-only
- narrator-known
- reader-known
- character-known
- safe for writer
- safe for reviewer

Compiler corrections the evidence pane will expose (Phase 0/3):

1. Scope secrets instead of dumping `secrets` into every writer prompt (`formatEntities`).
2. Send chapter-relevant terms, not the entire termbase (`buildTermbaseGlossary`).
3. Add the previous **accepted** summary and prose tail, plus open plot threads. Outline summaries are not continuity.
4. Replace the silent fallback to the first five entities when `active_canon_ids` is empty with a visible warning.
5. Replace `characters / 4` with an honest estimate and actual truncation against a budget, recording drop reasons.
6. Stop hardcoding Qi circulation, spiritual treasures, cultivation combat, and sect politics when the project is not in that register. This is not only the compiler's system prompt: `ConsistencyAuditor` audits “cultivation power scaling” and reports `Realm:` for every entity, all five `RevisionEngine` action prompts assume xianxia (“crackle and heat of Qi”, “sect prestige”, “Daoist concepts”), and `BeatGenerator` asks for an “evocative xianxia/progression chapter title”. A litrpg or sci-fi project inherits all of it. `register.rules.ts` is already wired — the compiler calls `getRegisterStyle(project.inspiration_tradition)` and uses its name and guidelines — and then hardcodes a xianxia “Prose Rhythm” block four lines below that call. The work is to move that block, and the auditor, reviser, and outliner equivalents, into the register module; not to introduce a module that already exists.

Structurally, `CompiledContext` returns concatenated strings (`systemPrompt`, `fullCompiledUserPrompt`) with three char-count numbers. The enabling change is for the compiler to return **structured sources** that the receipt is built from; the flat strings become a rendering of those sources, not the source of truth. Phase 1 freezes a minimal receipt (source ids, inclusion reason, estimate, run and model); Phase 3 adds the knowledge-scope, truncation, and diff views on top of it.

---

## 11. Approval service

Approval goes through one domain service and transaction:

```
approveDraft(draftId, expectedRevision, waiverIds)
```

That service verifies:

1. The draft revision or content hash is still current.
2. The latest L1 run matches the current audit input fingerprint: prose, active plan, relevant canon, termbase, and deterministic rule-set revisions.
3. No blocking findings remain, unless each has an explicit waiver with a reason (§8.6).
4. L2 has a distinct status: `not_run`, `passed`, `issues_found`, `unavailable`, or `failed` — recorded per layer, not folded into one boolean. Because L2 is advisory, `not_run`, `unavailable`, and `failed` do not block approval and are never displayed as `passed`.
5. The selected draft is not a cancelled or partial generation.
6. Approval and chapter pointer mutation occur atomically.

Approval does **not** settle canon. Settlement is step 8; Continue is step 9.

---

## 12. Keyboard grammar

The model picker’s browse-and-commit shortcuts must not be copied onto canon commitment and expensive generation. `Enter` is used constantly in forms and prose. `Ctrl/⌘+R` reloads the browser. `Ctrl/⌘+1–9` commonly changes browser tabs. `Ctrl/⌘+K` has browser-specific behavior. `Esc` should close the topmost overlay, not cancel a billed run.

This grammar governs surfaces that commit canon or spend money. The existing model picker keeps `Enter` and `Ctrl/⌘+1–9` as specified in `AGENTS.md`: it is a browse-only surface whose worst case is selecting the wrong model, and its shortcuts are live only while the picker is open.

Safer default grammar (Windows and macOS variants shown in the UI; all shortcuts configurable):

| Keys | Action |
|---|---|
| Arrow keys / `Alt+1–9` | Focus / highlight candidate *n* (does not commit) |
| `Ctrl/⌘+Enter` | Commit the focused candidate |
| `Alt+R` | Regenerate the current board |
| `Ctrl/⌘+Shift+Enter` | Advance the loop when the current gate allows it |
| `Esc` | Close the topmost overlay only |
| Visible **Stop** control | Abort the in-flight provider request; a separately scoped shortcut applies only while generation has focus |
| Command palette (Phase 5) | Jump to chapter, entity, term, or thread — choose a shortcut that does not fight the browser |

---

## 13. Phased build order

The previous Phase A–F order (Story Setup with “no new backend”, then Chapter Desk on the current SSE route, then audits, then proposals, then cancellation) would expose direct-mutating generation, un-abortable streams, unconditional approval, and ephemeral canon proposals under a UI that visually promised the new invariants.

**Phase 0 — close the invariant gaps** (before broad UI work)

- **Add a migration runner first.** `initializeSchema` only `exec`s `schema.sql`, which is entirely `CREATE TABLE IF NOT EXISTS`, and no `ALTER TABLE` exists anywhere in the tree — so every new column in this phase silently never reaches an existing database, and the failure appears at runtime rather than at `tsc`. A `PRAGMA user_version` counter with an ordered list of steps is enough. Per §0 this is one runner, not a migration culture. Nothing else in this phase is safe to start without it.
- Stop `clearOptions` from deleting a committed (selected) premise option. Filter the existing delete; do not introduce the Phase 2 option model to do it (§8.1, test 22).
- Make arc, outline, term, and revision generation non-authoritative.
- Add `authoritative_revisions` and active pointers for entities, terms, plot threads, arcs, chapter plans, and accepted chapter summaries (§8.2). Every commit leaves the prior version readable.
- Route the manual CRUD routes through that same commit service, and replace the three hard-`DELETE` routes with retirement of the active pointer (§8.2, §9.1). Hand edits and deletes leave history behind exactly as commits do.
- Add thread origination: thread CRUD, and persistence of `active_plot_thread_ids` when a chapter plan is committed — so the §4.2 ledger, the settlement analyzer, and its `thread_status` proposals have rows to operate on at all (§9.1).
- Give drafts a revision identity — immutable child rows, content hash, origin, partial flag — and an endpoint that persists a hand-edited revision (§8.3).
- Persist immutable context receipts and generation runs (§8.5).
- Split the audit result by layer and persist findings, audit-run status, and waivers as rows (§8.6).
- Add the settlement analyzer/service and persist classified canon/thread/summary proposals with source draft and quoted evidence (§8.7).
- Enforce audit/waiver rules in `approveDraft` (§11).
- Propagate `AbortSignal` through every HTTP provider and terminate CLI child processes on Stop; cancelled output remains partial and unapprovable.
- Add stale-input checks for context and audit receipts.
- Make existing export routes approved-only (§7).
- Replace or extend the integration test around these boundaries (§16).
- Do not ship option-board or Chapter Desk UI in this phase.

**Phase 1 — one complete chapter vertical slice**

Smallest usable Chapter Desk against the Mock provider and one project fixture:

```
beat candidate
→ context receipt
→ one draft candidate
→ hand-edit revision if needed
→ L1
→ approval
→ settlement
→ next chapter
```

Full-chapter drafts only. Stop performs real provider/CLI cancellation. Hand edits create revisions, but there is no automated repair or beat-scoped regeneration. L2 remains `not_run` until Phase 3. No Story Setup polish. Beat alternatives in this phase use plain `generation_options` rows without batch identity — the Phase 2 option model is not a prerequisite. One generate writes 2–3 rows for this chapter (`stage = beats`, `reference_id = chapter id`); the author picks one and commits it to the plan pointer. Regeneration in this phase replaces uncommitted rows for that `reference_id` only and does not touch `active_plan_revision_id`. Hand-edit of the committed plan is the iteration path. Cross-batch compare waits for Phase 2. What protects an accepted plan from regeneration here is the Phase 0 plan revision and active pointer (test 2), not the option model. The context receipt is frozen from this phase in its minimal form (§10) even though its richer views arrive in Phase 3 — a receipt that starts existing only in Phase 3 cannot be what Phase 1 approved against.

**Phase 2 — the option model, then the boards**

Introduce candidate batches, option status and lineage, and non-exclusive commit (§8.1), and mark uncommitted options `superseded` on regenerate instead of deleting them (committed-row retention is already Phase 0, test 22). Then apply the same candidate UI to premise, characters, world, termbase, arc, plot threads, and chapter planning, **after** every stage has safe backend semantics. The schema half lands before the first board renders. This is Story Setup.

**Phase 3 — evidence and continuity depth**

Evidence-bearing L2; canon/thread inboxes; overdue warnings; quality debt; context-source, knowledge-scope, and truncation views; derived workflow-state. **This phase delivers the Review Ledger surface** (§6) for deferrable proposals, quality debt, and read-only run history; continuity-critical settlement remains inline on the Chapter Desk from Phase 1. Interrupted runs show their frozen request, but Resume is not enabled until Phase 4.

**Phase 4 — segmented drafting and recovery**

Beat replacement candidates; segment-aware partial recovery; Resume as a linked replacement run from the frozen request and receipt; run-history actions. Real abort and whole-draft partial candidates already exist from Phase 0/1.

**Phase 5 — reader, export, and workflow polish**

**This phase delivers the Reader / Export surface** (§7). Full keyboard grammar, command palette, continuous reader, layout persistence, optional bounded multi-chapter operation that **pauses on any unresolved gate** and queues output as candidates.

Optional autopilot only after Phases 0–4 are proven by the 20-chapter Mock experiment.

Every phase ends with `npm test` and `npx tsc --noEmit`, and every feature must be operable against the mock provider.

---

## 14. Explicitly rejected UX patterns

- **No prose-first blank editor with an AI sidebar.** Beats come before prose.
- **No autopilot before the manual loop is proven**, and never one that accepts its own output.
- **No "Accept all" on canon proposals.**
- **No progress bar standing in for a token stream.** If it is not streaming, do not animate as if it is.
- **No AI-detector or originality percentage** presented as a quality, authorship, or copyright signal.
- **No green audit badge when the auditor was skipped, failed to run, or failed to parse.** Show `not_run`, `unavailable`, or `failed`.
- **No full-bible / full-corpus context toggle.**
- **No destructive overwrite.** Drafts, summaries, canon entities, terms, plot threads, arcs, and chapter plans always leave a prior version behind. Regeneration must not clobber an accepted plan.
- **No provider keys in the browser**, and no manuscript text in default logs.
- **No UI that promises choice-first while generate routes still write authoritative rows.**

---

## 15. Research evidence caveats

`RESEARCH.md` distinguishes implementation evidence from README claims, records limitations, and resists importing graph databases, queues, and worker fleets. That synthesis is useful. It does **not** demonstrate causally that cheap rejection produces higher-quality prose; no shared literary benchmark was run.

Do not restate the corpus as unambiguous about quality. The 20-chapter Mock experiment is where V2 tests whether this control pattern holds continuity (order, approved revisions, summaries, threads, canon history) — not a claim that it already produces better literature.

Primary per-repository proof is missing from the committed tree: `Research/` is specified to keep `RESEARCH.md` while ignoring third-party clones (`Research/*/`). Compact report artifacts (upstream URL, pinned commit, files inspected, tests attempted, caveats, license, lessons for V2) plus a `manifest.json` and a link-check should exist before treating individual repo citations as independently verifiable. Do not commit the clones.

---

## 16. Tests that define readiness

The suite is cumulative. Phase 0/1 tests must pass before broad UI work; Phase 3 and Phase 4 tests gate those capabilities; the experiment test gates autopilot. Replace or extend `tests/integration/workflow.test.ts` so it proves these boundaries rather than the old mutation-first pipeline:

1. **[Phase 0]** Regenerating an arc, termbase, or chapter outline changes no authoritative row until explicit commit.
2. **[Phase 0]** Regenerating an existing chapter never overwrites its accepted plan.
3. **[Phase 2]** Character candidates can be committed independently from the same batch.
4. **[Phase 0]** An unaudited draft, an edited draft, or a draft whose plan/canon/termbase/rule inputs changed after L1 cannot be approved.
5. **[Phase 0]** A hard L1 finding requires a correction or recorded waiver.
6. **[Phase 3]** L2 parse/provider failure produces `unavailable`, never `passed`; skipping L2 produces `not_run`.
7. **[Phase 1]** Cancelling a delayed Mock stream reaches the provider, persists at most a partial candidate, and finalizes nothing.
8. **[Phase 4]** Beat regeneration changes only the selected segment and invalidates the old audit.
9. **[Phase 0]** Canon and thread proposals carry source draft, quoted evidence, and decision status.
10. **[Phase 1]** The next chapter cannot start while a critical proposal is pending/deferred or no accepted actual summary exists; rejecting a summary does not satisfy the gate.
11. **[Phase 4]** Restarting marks an orphaned run interrupted; Resume creates one linked replacement run with the same frozen request and receipt and does not start automatically.
12. **[Phase 0]** Committing a candidate or settlement change over an existing entity, term, plot thread, arc, summary, or plan leaves the prior authoritative revision readable.
13. **[Phase 0]** A hand-edited draft persists as a new revision, and the edit invalidates the audit bound to its parent.
14. **[Phase 2]** Regenerating a stage leaves previously committed options in place and marks only prior active, uncommitted options superseded.
15. **[Experiment]** A deterministic 20-chapter Mock run preserves chapter order, approved revisions, accepted summaries, threads, and canon history.
16. **[Phase 0]** Single-chapter export rejects an unapproved chapter; full export rejects incomplete projects unless `partial=true`, and partial export never includes unapproved prose.
17. **[Phase 1]** A context receipt is immutable, exposes the exact application-authored messages/options plus included and dropped sources, and remains attributable to its run history.
18. **[Phase 1]** After settlement, the next chapter compiler uses the accepted actual summary and never the planned outline summary.
19. **[Phase 0]** A hand edit through the manual canon or termbase routes leaves the prior authoritative revision readable, and no route hard-deletes an authoritative row — deletion retires the active pointer and the history survives.
20. **[Phase 0]** A plot thread can be created and its status updated through a supported route; committing a chapter plan persists its referenced threads into `active_plot_thread_ids`; and the settlement analyzer can then emit a `thread_status` proposal against an existing thread.
21. **[Phase 0]** Opening a database created by the pre-Phase-0 schema applies the migration in order, adds every new table and column, seeds one authoritative revision per existing row, and preserves existing project data.
22. **[Phase 0]** Regenerating premises does not delete the option row already committed to the active bible. Uncommitted premise rows may still be removed; superseded-status and batch identity are Phase 2 (test 14).

Each phase is ready when its tagged tests and all earlier-phase tests pass. The complete manual-loop UX is working when the applicable tests pass against the mock provider **and**:

- A novel can be started and its first chapter approved-and-settled without typing a prompt by hand.
- The author can answer “why did V2 send that?” from the Context tab’s application-authored receipt.
- A locked-term violation cannot reach an approved draft without an explicit, recorded waiver.
- No chapter-derived canon entity or thread change occurs without an accepted proposal carrying quoted prose evidence; setup changes instead retain their committed option lineage.
- Chapter 200 takes the same loop as chapter 2, with settlement rather than a growing wizard.
