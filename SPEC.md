# WebnovelStudio V2 — Technology & Domain Baseline (SPEC.md)

**Authority.** This file is the stable technology and domain baseline. It is **not** the workflow, persistence, audit, or authority contract.

When documents disagree: `AGENTS.md` (engineering constraints) → `UX_WORKFLOW.md` (target product and backend contract) → source and tests (current behavior) → `README.md` (current user-visible capabilities) → this file.

Do not implement a paragraph here that `UX_WORKFLOW.md` forbids. Target candidate/commit boundaries, revisions, receipts, Stop, settlement, and migrations live in `UX_WORKFLOW.md`. Canonical current DDL is `src/db/schema.sql`. Canonical types are `src/core/models/`.

---

## 1. System overview

WebnovelStudio V2 is a local-first Node.js backend for serialized long-form web fiction (cultivation, xianxia, progression fantasy, litrpg, sci-fi/fantasy, and translated-register works).

### 1.1 Engineering principles (from `AGENTS.md`)

1. Choice-first **as a product rule**: the human commits canon. Current generate routes for arcs, outlines, and terms do not yet obey this — see `UX_WORKFLOW.md` §9.
2. Canon-aware continuity **as a target**: characters, power systems, sects, relationships, inventory, and plot threads live in SQLite and should be injected by a context compiler. The current compiler concatenates flat strings, includes the full termbase, uses a `characters / 4` estimate, and omits active threads.
3. Terminology and style DNA: locked translations and a de-AI scanner. Current L1 is narrower than the target gate (`UX_WORKFLOW.md` §5.2).
4. Radical simplicity: no distributed queues, no hash-chain migration frameworks, no lease locks.
5. UI-agnostic backend: Express REST + SSE. The shipped UI is the model picker playground only.

---

## 2. Architecture and module boundaries

Actual stack: Node.js, TypeScript (`"type": "module"`), Express, SQLite via `node:sqlite`, Zod, Vitest.

```
src/
├── config/             # Runtime config and environment
├── db/                 # SQLite connection, schema.sql, repositories
│   ├── schema.sql      # Current DDL (CREATE TABLE IF NOT EXISTS only)
│   ├── client.ts       # getDatabase / initializeSchema (no migration runner yet)
│   └── repositories/
├── core/               # Domain logic, decoupled from HTTP
│   ├── models/         # TypeScript types and Zod schemas
│   ├── providers/      # Mock, CLI, and HTTP adapters
│   ├── story/          # Premise generator, story bible
│   ├── canon/          # Entities
│   ├── terms/          # Termbase, register rules, style DNA
│   ├── outline/        # Arc planner, beat generator
│   ├── context/        # Context compiler (concatenated prompts today)
│   ├── draft/          # Chapter drafter, revision engine
│   ├── audit/          # L1 deterministic auditor, L2 consistency auditor
│   ├── sync/           # Canon proposal extraction
│   └── export/         # Markdown, TXT, HTML (not EPUB)
├── server/             # Express REST and SSE
│   ├── app.ts
│   ├── routes/
│   └── sse.ts
└── index.ts
```

`initializeSchema` sets `PRAGMA foreign_keys = ON` and `exec`s `schema.sql`. There is no `PRAGMA user_version` runner, no `ALTER TABLE`, and no WAL pragma in source. Phase 0A of `UX_WORKFLOW.md` adds the runner.

---

## 3. Current database

`src/db/schema.sql` is the source of truth for what exists today:

- `projects`, `story_bibles`
- `canon_entities`, `termbase`, `plot_threads`
- `story_arcs`, `chapters`, `chapter_drafts`
- `generation_options`

`plot_threads` has a repository and **zero callers** that create rows. `chapters.title`, `summary`, and `beats` are `NOT NULL`, so a chapter cannot exist as a plan-less workspace shell until Phase 0B.

Proposed tables and columns (`authoritative_revisions`, `generation_runs`, `context_receipts`, `audit_findings`, working copies, settlement rows, `source_run_id`, …) are specified only in `UX_WORKFLOW.md` §8.

---

## 4. Domain modules

Keep types in `src/core/models/`. This file does not duplicate Zod schemas.

| Module | Responsibility | Current gap (see `UX_WORKFLOW.md` §9) |
|---|---|---|
| Story bible | Premise options → select → active bible | `clearOptions` deletes prior premise rows on regenerate |
| Canon | Character/world options → select → entities | Commit overwrites same-name entities in place |
| Termbase | Locked terms and forbidden substitutions | `autoExtractTerms` calls `addTerm` immediately |
| Outline | Arcs and chapter beat sheets | `planArcs` / `generateChapterOutlines` write authoritative rows |
| Plot threads | Open promises and payoffs | No create path |
| Context compiler | Bounded prompt packet | Flat strings; full termbase; no threads; hardcoded xianxia block |
| Drafter | Stream chapter prose | No abort; saves after provider finishes |
| Auditor | L1 deterministic, L2 advisory | Merged `passed` boolean; L2 failure can look like a pass |
| Canon sync | Proposals from approved prose | Ephemeral JSON; no quoted evidence; no thread transitions |
| Export | Derived Markdown/TXT/HTML | Falls back to newest draft when none is approved |

---

## 5. Model providers

Unified `ModelProvider` in `src/core/providers/types.ts`: `generateText`, `generateStructured`, `streamText`, optional `listModels`.

Shipped adapters: Claude Code CLI, Codex CLI, Cursor Agent CLI, OpenCode CLI, Grok Build CLI, OpenAI / Anthropic / Gemini / OpenRouter / local HTTP, and Mock. Studio Codex default: `gpt-5.6-luna`, Max reasoning, Fast (`flex`). Catalog cache: `model-catalog-cache.json` beside the database.

Do not copy model-id lists from older drafts of this file; live catalogs and `src/core/providers/modelCatalog.ts` win.

---

## 6. HTTP surface

Envelope: `{ "success": boolean, "data"?: unknown, "error"?: string }`.

The current route list is in `README.md`. Target routes (workflow-state facets, draft revisions, settlement, Stop, approved-only export) are in `UX_WORKFLOW.md`. Do not add a second manuscript store; export stays derived.

---

## 7. Testing

- Unit: repositories (in-memory SQLite), L1 scanner, Zod schemas, provider adapters.
- Integration: `tests/integration/workflow.test.ts` currently certifies the **old** mutation-first pipeline (direct term/arc/outline writes, repository approve, auto-apply first canon proposal). That is not evidence the `UX_WORKFLOW.md` invariants hold.
- `npm test` and `npx tsc --noEmit` must pass. Features must work with the mock provider.

Replacement readiness tests are `UX_WORKFLOW.md` §16, tagged per Phase 0A–0E and later.

---

## 8. Frontend

The backend is UI-agnostic. The **shipped** frontend is the model picker playground (`src/ui/modelPicker/`). Story Setup, Chapter Desk, Review Ledger, and Reader/Export are specified in `UX_WORKFLOW.md` and must not be wired to current generate/approve routes.
