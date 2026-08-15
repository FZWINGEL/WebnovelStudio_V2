# WebnovelStudio V2 — UX Workflow Specification (UX_WORKFLOW.md)

**Derived from:** `Research/RESEARCH.md` (33-repo synthesis, 2026-08-15) checked against the current tree
(`src/db/schema.sql`, `src/server/routes/*`, `src/core/context/context.compiler.ts`).

**Goal this document serves:** make it easy for one author to produce a *very high quality* long-running
web novel. Those are two different problems and the workflow must solve both without trading one for
the other.

---

## 1. The two problems, and the one workflow that solves both

The corpus is unambiguous about where quality comes from, and it is not prompt wording:

- **Quality comes from cheap rejection.** Every stage emits candidates that cost almost nothing to
  discard, and every commit passes a gate that is allowed to fail. Systems that generate one artifact
  and edit it in place accumulate quality debt they cannot see.
- **Ease comes from one screen, repeated.** Staged wizards are pleasant once and miserable four hundred
  times. The strongest implementations reviewed make the sequence *visible and resumable* inside a
  single working surface.

Therefore V2's UX is one repeated verb — **propose → inspect → commit** — applied at every stage, hosted
in three surfaces: a setup flow, a daily-driver desk, and a review ledger.

### 1.1 Non-negotiable UX invariants

1. **Nothing becomes canon without an explicit human commit.** Not facts, not relationships, not thread
   status, not terminology. (Corpus failure mode #3: silent canon mutation.)
2. **Generation always produces alternatives, never a single fait accompli.**
3. **The author can always see exactly what the model was told**, including what was dropped.
4. **Deterministic gates are unskippable; LLM review is advisory but evidence-bearing.**
5. **A stop button aborts the provider request.** A UI-only stop flag is a lie and keeps billing.
6. **A failed or cancelled run can never finalize text.** Partials are candidates.
7. **Unresolved quality debt stays visible** rather than disappearing into an accepted draft.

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

The existing model picker and traits controls stay exactly where they are — a top-right pair available
from every surface, so model choice is never buried inside a generation dialog.

---

## 3. Surface 1 — Story Setup (option boards)

Choice-first from the very first click. Setup is a sequence of **option boards**, all identical in shape,
so the author learns one interaction and reuses it.

### 3.1 Board anatomy

```
┌─ Premise ─────────────────────────────── [Regenerate ⌘R] [Skip] ─┐
│                                                                   │
│  ⌘1 ┌───────────────┐  ⌘2 ┌───────────────┐  ⌘3 ┌──────────────┐ │
│     │ Title         │     │ Title         │     │ Title        │ │
│     │ 2-line hook   │     │ 2-line hook   │     │ 2-line hook  │ │
│     │ ─────────     │     │ ─────────     │     │ ─────────    │ │
│     │ themes · tone │     │ themes · tone │     │ themes· tone │ │
│     │ [Edit][Merge] │     │ [Edit][Merge] │     │ [Edit][Merge]│ │
│     └───────────────┘     └───────────────┘     └──────────────┘ │
│                                                                   │
│  Seed / steer:  [_______________________________________] ↵       │
└───────────────────────────────────────────────────────────────────┘
```

Every card supports four actions: **select**, **edit** (open the payload as a form, commit the edited
version), **merge** (mark 2+ cards, produce a combined candidate), and **discard**. Regenerate keeps the
previous batch in history rather than replacing it — comparing across batches is how authors find the
premise they actually want.

### 3.2 Board sequence

| Board | Backing endpoints | Notes |
|---|---|---|
| Premise / story bible | `POST /projects/:id/bible/generate` → `GET /projects/:id/bible/options` → `POST /projects/:id/bible/select` | Seed field accepts a rough idea or a full pitch |
| Characters | `POST /projects/:id/canon/generate-characters` → `POST /projects/:id/canon/select-character` | Multi-select; several characters commit from one batch |
| World & power system | `POST /projects/:id/canon/generate-world` → `POST /projects/:id/canon/select-world` | Realm ladder is the highest-leverage artifact for cultivation work |
| Termbase | `POST /projects/:id/termbase/extract`, `POST /projects/:id/termbase` | Show `forbidden_substitutions` prominently — this is the field that later fails L1 |
| Arc skeleton | `POST /projects/:id/arcs/generate` | Arcs only; chapters are outlined on demand, not 400 upfront |

### 3.3 Setup exit condition

Setup is "done" when the project has an active bible, ≥1 protagonist, a power ladder, a locked termbase,
and arc 1. The UI states this as a five-item checklist, not a progress bar, and lets the author enter the
Chapter Desk early with warnings rather than blocking.

---

## 4. Surface 2 — Chapter Desk (the daily driver)

One screen, three panes, fixed positions. The author should be able to write chapter 240 without
navigating anywhere.

```
┌── SPINE ─────────┬── WORKBENCH ───────────────────┬── EVIDENCE ─────────┐
│ Arc 3: Sect War  │  BEATS                          │ [Context][Audit]    │
│  ▸ 238 approved  │  1 ▸ Arrival at the furnace  ⟳ │ [Canon][Threads]    │
│  ▸ 239 approved  │  2 ▸ Elder Mo's demand       ⟳ │                     │
│  ▸ 240 drafting ●│  3 ▸ Qi backlash             ⟳ │ Included sources    │
│    241 outlined  │  4 ▸ Hook: the sealed name   ⟳ │  · bible v3         │
│                  │  ────────────────────────────── │  · ch238-239 summ.  │
│ THREADS          │  PROSE           1,840 / 2,000  │  · prose tail 400w  │
│ ⚠ Sealed name    │                                 │  · 3 entities       │
│   due by 235     │  The furnace hall stank of ...  │  · 7 of 84 terms    │
│ ● Mo's debt      │  ...                            │  · 2 open threads   │
│   open · ch 210  │                                 │ Est. 6,120 tokens   │
│ ✓ Bone token     │  [Stop] [Regenerate beat 3]     │ Dropped: 1 summary  │
│   resolved 236   │                                 │ [Show full prompt]  │
└──────────────────┴────────────────────────────────┴─────────────────────┘
```

### 4.1 Left pane — the spine

- **Chapter list** grouped by arc, each with a status pill straight from `chapters.status`
  (`outlined` · `drafting` · `audited` · `approved`). The current chapter is anchored; the list scrolls
  around it.
- **Thread ledger** below, from `plot_threads`. Three states matter visually: **overdue** (⚠, when
  `target_resolution_chapter` < current chapter and status is not `resolved`), **open/progressing** (●),
  and recently **resolved** (✓, kept briefly for satisfaction and sanity-checking).
- Clicking a thread pins it into the chapter's `active_plot_thread_ids`, which is how the author steers
  payoff without writing prompt instructions.

The overdue badge is the single highest-value continuity widget in the corpus — Nigh, ainovel-cli, and
Novel Creator Skill all independently build a version of it. It is deterministic, cheap, and it prevents
the most common serial-fiction failure: promises the author forgot they made.

### 4.2 Center pane — beats above prose

Beats are editable rows (`chapters.beats`), each with instruction, expected characters, and target words.
Prose renders beneath, segmented by beat.

- **Beats are generated as candidates too.** 2–3 alternative beat sheets for the chapter, chosen on the
  same board as everything else. Cheap to generate, decisive for quality.
- **Beat-scoped regeneration** (⟳ on each row) rewrites one beat without touching the rest. This is what
  makes retry affordable and keeps context bounded.
- **Hand-edited beats are first-class**, not a fallback. Most high-quality chapters will be
  author-planned and model-executed.
- Word count tracks against `target_word_count` live, colored against the L1 bounds so the author sees a
  gate failure coming instead of discovering it after generation.
- **Stop** is always visible while streaming and must abort the provider request.

### 4.3 Right pane — the evidence pane

Four tabs. This pane is the entire difference between a trustworthy tool and a black box.

**Context** — the compiled packet from `GET /chapters/:id/context`, shown as a source list with
per-section token estimates, plus an explicit **Dropped** list of what was truncated. "Show full prompt"
expands the literal text. Authors fix bad chapters here, before spending a generation.

**Audit** — L1 findings first (hard, deterministic), then L2 findings (advisory, each with a quoted span
and severity). Clicking a finding scrolls and highlights the offending prose. One "Repair" offer per
draft, bounded; if repair fails, the finding stays.

**Canon** — proposals extracted from the current draft, each with the sentence that justified it.
Accept/reject individually. Never a bulk accept.

**Threads** — proposed thread status changes (opened, progressed, resolved) with the same
evidence-and-commit treatment.

---

## 5. The chapter loop

Six steps. Each produces a persisted artifact and ends in an explicit commit.

| # | Step | Author action | Gate |
|---|---|---|---|
| 1 | **Plan** | Pick or splice a beat sheet; edit freely | — |
| 2 | **Preview** | Glance at the Context tab | Author judgment |
| 3 | **Draft** | Stream, beat-scoped or full chapter | Partial ⇒ candidate only |
| 4 | **Gate (L1)** | Read findings, fix or regenerate | **Hard** — locked terms, banned phrases, length, beat coverage, dead-character contradictions |
| 5 | **Review (L2)** | Read evidence, accept one repair | Advisory; never green when the reviewer failed to parse |
| 6 | **Commit** | Approve draft, then triage canon proposals | Two separate acts |

After step 6 a single **Continue →** affordance opens the next chapter with its beat board pre-loaded.
That is the ease multiplier: the steady state should feel like pressing the same three keys, not
navigating a wizard.

### 5.1 L1 is where quality is actually protected

Terminology drift and register slippage are exactly what an LLM reviewer waves through and a string
comparison catches every time. `termbase.forbidden_substitutions` and the de-AI cliché list must **fail
closed** — red is red, with an explicit "accept with debt" action that records the finding in the ledger
rather than silently clearing it.

### 5.2 Keyboard grammar (reused from the model picker)

| Keys | Action |
|---|---|
| `Enter` / click | Commit the focused candidate |
| `Ctrl/⌘ + 1–9` | Commit candidate *n* |
| `⌘R` | Regenerate the current board |
| `⌘↵` | Advance the loop (draft → audit → approve) |
| `Esc` | Stop streaming / close popover |
| `⌘K` | Jump to chapter, entity, term, or thread |

Choosing a premise should feel exactly like choosing a model. One grammar, learned once.

---

## 6. Surface 3 — Review Ledger

An inbox, visited between chapters or in batches.

- **Canon proposals** awaiting decision, grouped by source chapter, each with quoted evidence,
  confidence, and a diff against the current entity record. Individual accept/reject only.
- **Quality debt**: L1/L2 findings the author accepted anyway, grouped by chapter and severity. This list
  existing at all is what stops slow decay across 200 chapters.
- **Run history**: generation runs with status, stage, model receipt, token usage, and error. Interrupted
  runs offer **Resume** using the original frozen intent — never a fresh guess at what was being written.

---

## 7. Surface 4 — Reader / Export

A distraction-free continuous read of approved prose (the fastest quality check any author has), with
per-chapter jump-to-edit. Export stays derived: `GET /projects/:id/export` and
`GET /chapters/:id/export` (Markdown / TXT / HTML). Never a separate stored copy of the manuscript.

---

## 8. Backend seams this UX requires

Setup and most of the chapter loop are already served. Four seams gate the rest, and they are the same
four ranked highest in `RESEARCH.md` §"V2 gap map".

| UX capability | Status | Missing piece |
|---|---|---|
| Option boards (premise, characters, world) | **Ready** | Renderer only |
| Beat / prose candidate boards | Partial | `generation_options.stage` already allows `beats` and `draft`; persist them, add `combine` / `edit` mutations |
| Context evidence pane | Partial | Compiler must return source IDs, truncation list, and locale-aware token estimates instead of `chars / 4` |
| Canon proposal inbox | **Missing** | `canon_proposals` table (proposals from `analyzeDraftForCanonUpdates` are currently ephemeral); `apply-proposal` must require an accepted row |
| Thread ledger + overdue badges | **Missing** | `plot_threads` has a table but **no CRUD routes**; overdue check belongs in L1 |
| Queryable quality debt | **Missing** | Audit findings as rows, not JSON stuffed into `chapter_drafts.audit_summary` |
| Working Stop button, Resume | **Missing** | `generation_runs` table + `AbortController` through the SSE route; today the stream route saves the draft after the provider finishes, with no abort path |
| Named stream events | Partial | `token`/`completed`/`draft_saved` → `started`/`delta`/`progress`/`warning`/`failed`/`cancelled`/`done` |

### 8.1 Context compiler corrections the evidence pane will expose

Reading `src/core/context/context.compiler.ts` against the research, four fixes are prerequisites for a
Context tab that is honest:

1. **Stop injecting `secrets` into writer prompts** (`formatEntities`) — dossiers leak information the
   POV character does not have.
2. **Stop injecting the entire termbase** (`buildTermbaseGlossary`) — send chapter-relevant terms only.
3. **Add the previous prose tail** and **open plot threads**; summaries alone lose voice and promises.
4. **Replace the silent fallback** to the first five entities when `active_canon_ids` is empty with a
   visible warning in the Context tab.

---

## 9. Phased build order

Each phase is independently useful and ends in something the author can actually operate.

**Phase A — make choice visible.** Option board component + Story Setup wired to the existing
generate/options/select routes. No new backend. Outcome: a project can be created entirely
choice-first through the UI.

**Phase B — the desk shell.** Three-pane Chapter Desk with the spine, editable beats, full-chapter
draft via existing SSE, and the Context tab from `GET /chapters/:id/context`. Outcome: chapters can be
written end to end, with the prompt inspectable.

**Phase C — the gates.** Audit tab against `POST /drafts/:id/audit`, fail-closed L1 on locked terms,
evidence-bearing L2, one bounded repair, approve via `POST /drafts/:id/approve`. Add audit findings as
rows. Outcome: quality is enforced rather than hoped for.

**Phase D — proposals and threads.** `canon_proposals` table, `plot_threads` routes, the Review Ledger,
overdue thread warnings in L1. Outcome: continuity holds past chapter 50.

**Phase E — runs, cancel, resume.** `generation_runs`, `AbortController` end to end, named stream
events, beat-scoped regeneration, run history. Outcome: long sessions are safe and interruptible.

**Phase F — reader and polish.** Continuous reader, export surface, `⌘K` palette, keyboard-complete loop.

Optional, only after A–F are proven: bounded multi-chapter autopilot that **pauses on any unresolved
gate** and queues its output as candidates.

Every phase ends with `npm test` and `npx tsc --noEmit`, and every feature must be operable against the
mock provider.

---

## 10. Explicitly rejected UX patterns

Straight from `RESEARCH.md` §"Repeated failure modes and rejected patterns", stated as UI rules:

- **No prose-first blank editor with an AI sidebar.** It is pleasant for chapter 3 and loses continuity
  by chapter 40. Beats come before prose.
- **No autopilot before the manual loop is proven**, and never one that accepts its own output.
- **No "Accept all" on canon proposals.**
- **No progress bar standing in for a token stream.** If it is not streaming, do not animate as if it is.
- **No AI-detector or originality percentage** presented as a quality, authorship, or copyright signal.
- **No green audit badge when the auditor failed to run or parse.** Show "audit unavailable".
- **No full-bible / full-corpus context toggle.** More context measurably degrades output and costs more.
- **No destructive overwrite.** Drafts, summaries, and canon always leave a prior version behind.
- **No provider keys in the browser**, and no manuscript text in default logs.

---

## 11. Acceptance checks for the workflow

The UX is working when all of these are true against the mock provider:

1. A novel can be started and its first chapter approved without typing a single prompt by hand.
2. The author can answer "why did the model write that?" from the Context tab alone.
3. A locked-term violation cannot reach an approved draft without an explicit, recorded debt decision.
4. Stopping a stream leaves a candidate, aborts the request, and finalizes nothing.
5. Killing the process mid-generation loses no accepted text, and the run offers Resume.
6. No canon entity ever changes without an accepted proposal carrying quoted evidence.
7. Chapter 200 takes the same number of keystrokes as chapter 2.
