# WebnovelStudio V2 — UX Workflow Specification (UX_WORKFLOW.md)

**Status:** Product direction approved. This file is the implementation contract. The current backend does **not** yet satisfy these invariants; do not wire UI to the existing generate/approve routes as if it did.

**Checked against:** `src/db/schema.sql`, `src/server/routes/*`, `src/core/outline/arc.planner.ts`, `src/core/outline/beat.generator.ts`, `src/core/terms/termbase.manager.ts`, `src/core/draft/chapter.drafter.ts`, `src/core/audit/*`, `src/core/context/context.compiler.ts`, `src/db/repositories/option.repo.ts`, `tests/integration/workflow.test.ts` (source-level review, 2026-08-15). Runtime `npm test` was not reproduced in the review environment.

**Research posture:** `Research/RESEARCH.md` is a curated convenience-sample synthesis, not a measured prose-quality result. Per-repository report artifacts linked from that file are not in the committed tree. Treat research conclusions as **architecture hypotheses for the 20-chapter experiment**, not as proven literary outcomes. See §17.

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

1. **Nothing becomes canon without an explicit human commit.** Not facts, not relationships, not thread status, not terminology, not chapter summaries. Generation may never call `createArc`, `updateChapter`, `addTerm`, or equivalent authoritative mutations directly.
2. **Generation never commits directly.** High-leverage planning stages (premise, characters, world, term candidates, arcs, beat sheets) default to multiple alternatives. Every prose run creates a durable candidate. Repeated runs accumulate alternatives without overwriting earlier work. Automatically generating multiple 2,000–3,500-word chapters is not required.
3. **The author can inspect the exact application-authored messages, context sources, provider options, and omissions sent through V2.** CLI tools and providers may apply internal wrappers that V2 cannot observe. Do not promise “exactly what the model was told.”
4. **Running L1 is unskippable.** Blocking findings require either correction or a deliberate waiver with a reason. Locked-term violations are blockers. Generic AI-cliché matches are configurable warnings, not universal hard failures. Dead-character and possession contradictions are deterministic blockers only where the relevant state is structured and unambiguous. L2 is advisory and evidence-bearing; `unavailable` / `failed` is never presented as `passed`.
5. **A stop button aborts the provider request.** A UI-only stop flag is a lie and keeps billing.
6. **A failed or cancelled run can never finalize text.** Partials are candidates.
7. **Unresolved quality debt stays visible** rather than disappearing into an accepted draft.
8. **Continue requires continuity-critical settlement.** The next chapter must not compile against unresolved deaths, status, location, power, possession, time, identity, thread resolution, or accepted chapter summary.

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

**Do not ship this surface against the current generate routes.** Premise, character, and world already persist candidates in `generation_options`, but the option model cannot represent batches, multi-commit, or discarded history (§9.2). Arc, outline, and term extraction currently write authoritative rows on generate (§9.1). Story Setup is Phase 2, after Phase 0 closes those gaps.

### 3.1 Board anatomy

```
┌─ Premise ─────────────────────────────── [Regenerate Alt+R] [Skip] ─┐
│                                                                     │
│  Alt+1 ┌─────────────┐  Alt+2 ┌─────────────┐  Alt+3 ┌────────────┐ │
│        │ Title       │        │ Title       │        │ Title      │ │
│        │ 2-line hook │        │ 2-line hook │        │ 2-line hook│ │
│        │ ─────────   │        │ ─────────   │        │ ─────────  │ │
│        │ themes·tone │        │ themes·tone │        │ themes·tone│ │
│        │ [Edit][Merge]        │ [Edit][Merge]        │ [Edit][Merge]│
│        └─────────────┘        └─────────────┘        └────────────┘ │
│                                                                     │
│  Seed / steer:  [_______________________________________]           │
│  Commit: Ctrl/⌘+Enter                                               │
└─────────────────────────────────────────────────────────────────────┘
```

Every card supports: **focus/select**, **edit** (open the payload as a form, commit the edited descendant), **merge** (mark 2+ cards, produce a combined candidate with parent ids), and **discard**. Regenerate appends a new **batch**; previous batches remain inspectable. Comparing across batches is how authors find the premise they actually want.

Do not overload a single `is_selected` flag to mean highlighted, shortlisted, accepted, and committed. Those are different states (§9.2).

### 3.2 Board sequence

| Board | Intended operations | Current source (do not treat as ready) |
|---|---|---|
| Premise / story bible | generate candidate batch → inspect / edit / merge / discard → explicit commit | `generatePremiseOptions` writes `generation_options` then `clearOptions` on regenerate (destroys prior batches). Commit exists. |
| Characters | same; **independent multi-commit** from one batch | Generate persists options. `selectOption()` clears every other selection in the same stage/reference, which conflicts with multi-select. |
| World & power system | same | Same option-table limitations as characters. |
| Termbase | generate candidates; show `forbidden_substitutions` prominently | **`autoExtractTerms()` immediately `addTerm`s.** No candidate boundary. |
| Arc skeleton | generate candidates; arcs only, not 400 chapters | **`ArcPlanner.planArcs()` immediately `createArc`s.** No candidate boundary. |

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

Clicking a thread pins it into the chapter’s `active_plot_thread_ids`. That steers payoff without writing prompt instructions.

### 4.3 Center pane — beats above prose

Beats are editable rows (`chapters.beats`), each with instruction, expected characters, and target words.

- **Beats are generated as candidates.** 2–3 alternative beat sheets for the chapter, chosen on the same board as everything else. Regeneration must not overwrite an accepted plan.
- **Hand-edited beats are first-class**, not a fallback.
- Word count tracks against `target_word_count` live, colored against the L1 bounds so the author sees a gate failure coming.
- **Stop** is always visible while streaming, must abort the provider request, and is a dedicated control. Esc does not cancel an expensive run (§12).

**Beat-scoped regeneration and “prose segmented by beat” are Missing, not Partial.** Today each draft is one `prose` string. `draftBeatByBeat` concatenates into `accumulatedProse` and persists only the final combined string, with no beat-to-prose mapping, segment id, source run, or replacement lineage. Each beat is sent only the accumulated preceding prose, the current beat instruction, and expected characters — **not** the complete compiled user context. Until an explicit segment representation exists (§9.3), the workbench shows a single prose document under the beat list. “Regenerate beat 3” is not offered.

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

**Audit** — L1 findings first (hard, deterministic, bound to a draft revision), then L2 findings (advisory, each with a quoted span, severity, and a distinct status: `passed` · `issues_found` · `unavailable` · `failed`). Clicking a finding scrolls and highlights the offending prose. One “Repair” offer per draft, bounded; if repair fails, the finding stays. Repair output is a candidate revision, not an in-place overwrite.

**Canon** — proposals extracted from the current draft, each with the sentence that justified it. Accept/reject individually. Never a bulk accept.

**Threads** — proposed thread status changes (opened, progressed, resolved, dropped) with the same evidence-and-commit treatment.

---

## 5. The chapter loop

Eight steps. Each produces a persisted artifact. Prose approval and canon mutation are separate acts. The loop does not end at “approve draft.”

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

L2
  Evidence-bearing advisory review
  → optional single repair candidate
  → unavailable is never passed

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
| 6 | **Review (L2)** | Read evidence; optionally accept one repair candidate | Advisory; `unavailable`/`failed` never counts as `passed` |
| 7 | **Approve prose** | Approve this revision | Domain service: `approveDraft(draftId, expectedRevision, waiverIds)` — see §11 |
| 8 | **Settle** | Accept actual summary + continuity-critical proposals | **Continue is blocked** until critical items are decided |

After settlement a single **Continue** affordance opens the next chapter with its beat board pre-loaded. That is the ease multiplier: the steady state should feel like repeating the same loop, not navigating a wizard.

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

The Review Ledger is suitable for deferrable decisions between chapters or in batches. Continuity-critical facts (breakthrough, death, item changing hands) cannot wait in a batch inbox until chapter 18 if chapter 13 needs them.

### 5.2 L1 is where register is actually protected

Terminology drift is exactly what an LLM reviewer waves through and a string comparison catches. `termbase.forbidden_substitutions` must **fail closed**. Cliché matches are heuristic and can flag intentional prose — configurable warnings, recorded as debt if accepted, not universal hard failures.

Current L1 is narrower and softer than a quality gate: word-count is effectively −25% / +35%, low count is a warning, over-length is info, clichés are warnings, only forbidden substitutions are critical, and beat coverage, chapter ordering, thread deadlines, and dead-character contradictions are not implemented. The UX may describe the intended gate; the implementation must catch up in Phase 0/3 rather than pretending the current auditor already is that gate.

---

## 6. Surface 3 — Review Ledger

An inbox for **deferrable** proposal decisions and quality debt. Continuity-critical items are decided on the Chapter Desk before Continue.

- **Canon / thread proposals** awaiting decision, grouped by source chapter, each with quoted evidence, source draft id, confidence, decision status, and a diff against the current entity record. Individual accept/reject only.
- **Quality debt:** L1/L2 findings the author waived, grouped by chapter and severity, each with a reason. This list existing at all is what stops slow decay across 200 chapters.
- **Run history:** generation runs with status, stage, frozen intent, model receipt, token usage, and error. Interrupted runs offer **Resume** using the original frozen intent — never a fresh guess at what was being written.

---

## 7. Surface 4 — Reader / Export

A distraction-free continuous read of **approved** prose (the fastest quality check any author has), with per-chapter jump-to-edit. Export stays derived: `GET /projects/:id/export` and `GET /chapters/:id/export` (Markdown / TXT / HTML). Never a separate stored copy of the manuscript.

Phase 5. Not a substitute for settlement or audits.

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

### 8.1 Minimal option model

`generation_options` cannot support the documented boards. There is no batch identity; each generated set restarts `option_index` at zero; listing orders only by `option_index`; `selectOption()` clears every other selection in the same stage/reference.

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
- status             active | discarded | committed
- parent_option_ids
- committed_at

user_decisions
- target_type
- target_id
- action
- rationale
- created_at
```

### 8.2 Planned vs accepted chapter summary

Chapters need both a **planned** outline summary (beat-sheet intent) and an **accepted** post-write summary used by the context compiler. Do not reuse the outline summary as continuity for the next chapter after approval.

### 8.3 Draft segments (Phase 4 only)

Smallest explicit representation — either a `draft_segments` table or a validated `segments_json` on an immutable draft revision:

```
id, draft_id, beat_id, sequence, prose, source_run_id, parent_segment_id
```

Until this exists, beat-scoped regeneration stays Missing.

### 8.4 Generation runs

A small SQLite `generation_runs` record (not a distributed orchestrator): frozen intent, context receipt id, status, cancellation signal, provider/model/options, error. Restarting during a run offers the same frozen intent rather than making a new model call.

---

## 9. Backend readiness (current source)

Setup and the chapter loop are **not** already served. The previous “Ready / renderer only” and “no new backend” claims were inaccurate.

### 9.1 Direct-write paths that violate invariant 1

| Location | What happens today |
|---|---|
| `ArcPlanner.planArcs()` | Inserts generated arcs into `story_arcs` via `createArc`. No candidate or selection boundary. `POST /projects/:id/arcs/generate`. |
| `BeatGenerator.generateChapterOutlines()` | Creates chapters, and **updates an existing chapter in place** when the same number exists — overwriting title, summary, beats, word target, hook, POV, and active entities before the author chooses. `POST /projects/:id/outline/generate`. |
| `TermbaseManager.autoExtractTerms()` | Immediately `addTerm` (create or update). `POST /projects/:id/termbase/extract`. |
| `POST /drafts/:id/approve` → `approveDraft()` | Marks the draft approved and sets chapter status without checking audit, revision freshness, L1, waivers, L2 status, or cancelled/partial generation. |
| `ConsistencyAuditor.auditDraft()` catch | On L2 throw/parse failure, returns the L1 result. If L1 passed, the combined audit can appear passed while L2 was unavailable. |
| `CanonSyncEngine.analyzeDraftForCanonUpdates` / `applyProposal` | Proposals are ephemeral JSON. `apply-proposal` mutates canon from a request body with no persisted accepted row. |
| `RevisionEngine.revisePassage` | Returns a string. No durable candidate revision, no audit invalidation. |
| `GET /chapters/:id/draft/stream` | Saves the draft after the provider finishes. No abort path. |
| `OptionRepository.selectOption` | Clears every other selection in the same stage/reference. Conflicts with independent multi-commit of characters. |
| `StoryBibleManager.generatePremiseOptions` | `clearOptions` then save — prior batches disappear. |

Premise / character / world generate-then-select **do** exist, and those three stages are the only current choice-first islands. They still lack batches, decision lineage, and non-exclusive selection.

### 9.2 Capability table

| UX capability | Status | Missing piece |
|---|---|---|
| Option boards (premise, characters, world) | **Partial** | Renderer plus `generation_batches`, non-exclusive commit, discarded/committed status, parent ids, `user_decisions`. Not “no new backend.” |
| Arc / outline / term candidate boards | **Missing** | Split generate vs commit; stop `createArc` / `updateChapter` / `addTerm` from generate |
| Beat / prose candidate boards | **Partial** | `generation_options.stage` allows `beats` and `draft`; no batch identity; drafts accumulate as rows but outline regen overwrites the chapter plan |
| Beat-scoped regeneration / segmented prose | **Missing** | Segment representation, replacement candidates, frozen context per beat, audit invalidation |
| Context evidence pane | **Partial** | Compiler returns concatenated prompts and `chars/4` estimates. No source IDs, truncation list, knowledge scope, immutable receipt, or locale-aware tokens. Secrets are injected. Entire termbase is included. Previous prose and open threads are absent. Empty `active_canon_ids` silently falls back to the first five entities. System prompt hardcodes Qi / treasures / cultivation combat / sect politics. |
| Draft approval with gates | **Missing** | `approveDraft(draftId, expectedRevision, waiverIds)` domain service; atomic chapter pointer mutation |
| Chapter settlement | **Missing** | Planned vs accepted summary; persisted classified proposals; Continue blocked on critical items |
| Canon / thread proposal inbox | **Missing** | Persisted proposals with source draft, quoted evidence, decision status; `plot_threads` has a table but no CRUD routes |
| Queryable quality debt | **Missing** | Audit findings as rows bound to a draft revision, plus waiver records |
| Working Stop, Resume | **Missing** | `generation_runs` + `AbortController` through the SSE route |
| Derived workflow state | **Missing** | `GET /chapters/:id/workflow-state` |
| Named stream events | Partial | `token`/`completed`/`draft_saved` → `started`/`delta`/`progress`/`warning`/`failed`/`cancelled`/`done` |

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
run ID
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
6. Stop hardcoding Qi circulation, spiritual treasures, cultivation combat, and sect politics in the system prompt when the project is not in that register.

---

## 11. Approval service

Approval goes through one domain service and transaction:

```
approveDraft(draftId, expectedRevision, waiverIds)
```

That service verifies:

1. The draft revision or content hash is still current.
2. L1 was run against that exact revision.
3. No blocking findings remain, unless each has an explicit waiver with a reason.
4. L2 has a distinct status: `passed`, `issues_found`, `unavailable`, or `failed`.
5. The selected draft is not a cancelled or partial generation.
6. Approval and chapter pointer mutation occur atomically.

Approval does **not** settle canon. Settlement is step 8.

---

## 12. Keyboard grammar

The model picker’s browse-and-commit shortcuts must not be copied onto canon commitment and expensive generation. `Enter` is used constantly in forms and prose. `Ctrl/⌘+R` reloads the browser. `Ctrl/⌘+1–9` commonly changes browser tabs. `Ctrl/⌘+K` has browser-specific behavior. `Esc` should close the topmost overlay, not cancel a billed run.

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

- Make arc, outline, term, and revision generation non-authoritative.
- Introduce candidate batches and decision lineage (§8.1).
- Persist canon/thread proposals with source draft and quoted evidence.
- Distinguish planned and accepted chapter summaries.
- Enforce audit/waiver rules in `approveDraft` (§11).
- Add a minimal `generation_runs` record and cancellation signal.
- Add stale-input revision checks.
- Replace or extend the integration test around these boundaries (§16).
- Do not ship option-board or Chapter Desk UI in this phase.

**Phase 1 — one complete chapter vertical slice**

Smallest usable Chapter Desk against the Mock provider and one project fixture:

```
beat candidate
→ context receipt
→ one draft candidate
→ L1
→ approval
→ settlement
→ next chapter
```

Full-chapter drafts only. No beat-scoped regeneration. No Story Setup polish.

**Phase 2 — generalize the option-board component**

Apply the same candidate UI to premise, characters, world, termbase, arc, and chapter planning **after** every stage has safe backend semantics.

**Phase 3 — evidence and continuity depth**

Evidence-bearing L2; canon/thread inboxes; overdue warnings; quality debt; context-source, knowledge-scope, and truncation views; derived workflow-state.

**Phase 4 — segmented drafting and recovery**

Beat replacement candidates; partial candidates; real abort; resume from frozen intent; run history.

**Phase 5 — reader, export, and workflow polish**

Full keyboard grammar, command palette, continuous reader, layout persistence, optional bounded multi-chapter operation that **pauses on any unresolved gate** and queues output as candidates.

Optional autopilot only after Phases 0–4 are proven by the 20-chapter Mock experiment.

Every phase ends with `npm test` and `npx tsc --noEmit`, and every feature must be operable against the mock provider.

---

## 14. Explicitly rejected UX patterns

- **No prose-first blank editor with an AI sidebar.** Beats come before prose.
- **No autopilot before the manual loop is proven**, and never one that accepts its own output.
- **No "Accept all" on canon proposals.**
- **No progress bar standing in for a token stream.** If it is not streaming, do not animate as if it is.
- **No AI-detector or originality percentage** presented as a quality, authorship, or copyright signal.
- **No green audit badge when the auditor failed to run or parse.** Show `unavailable` or `failed`.
- **No full-bible / full-corpus context toggle.**
- **No destructive overwrite.** Drafts, summaries, and canon always leave a prior version behind. Outline regeneration must not clobber an accepted plan.
- **No provider keys in the browser**, and no manuscript text in default logs.
- **No UI that promises choice-first while generate routes still write authoritative rows.**

---

## 15. Research evidence caveats

`RESEARCH.md` distinguishes implementation evidence from README claims, records limitations, and resists importing graph databases, queues, and worker fleets. That synthesis is useful. It does **not** demonstrate causally that cheap rejection produces higher-quality prose; no shared literary benchmark was run.

Do not restate the corpus as unambiguous about quality. The 20-chapter Mock experiment is where V2 tests whether this control pattern holds continuity (order, approved revisions, summaries, threads, canon history) — not a claim that it already produces better literature.

Primary per-repository proof is missing from the committed tree: `Research/` is specified to keep `RESEARCH.md` while ignoring third-party clones (`Research/*/`). Compact report artifacts (upstream URL, pinned commit, files inspected, tests attempted, caveats, license, lessons for V2) plus a `manifest.json` and a link-check should exist before treating individual repo citations as independently verifiable. Do not commit the clones.

---

## 16. Tests that define readiness

Before building the broad UI, replace or extend `tests/integration/workflow.test.ts` so it proves the new boundaries rather than the old mutation-first pipeline:

1. Regenerating an arc, termbase, or chapter outline changes no authoritative row until explicit commit.
2. Regenerating an existing chapter never overwrites its accepted plan.
3. Character candidates can be committed independently from the same batch.
4. An unaudited or stale draft cannot be approved.
5. A hard L1 finding requires a correction or recorded waiver.
6. L2 parse/provider failure produces `unavailable`, never `passed`.
7. Cancelling a delayed Mock stream reaches the provider, persists at most a partial candidate, and finalizes nothing.
8. Beat regeneration (Phase 4) changes only the selected segment and invalidates the old audit.
9. Canon and thread proposals carry source draft, quoted evidence, and decision status.
10. The next chapter cannot start while continuity-critical settlement is unresolved.
11. Restarting during a run offers the same frozen intent rather than making a new model call.
12. A deterministic 20-chapter Mock run preserves chapter order, approved revisions, summaries, threads, and canon history.

The UX is working when those tests pass against the mock provider **and**:

- A novel can be started and its first chapter approved-and-settled without typing a prompt by hand.
- The author can answer “why did V2 send that?” from the Context tab’s application-authored receipt.
- A locked-term violation cannot reach an approved draft without an explicit, recorded waiver.
- No canon entity changes without an accepted proposal carrying quoted evidence.
- Chapter 200 takes the same loop as chapter 2, with settlement rather than a growing wizard.
