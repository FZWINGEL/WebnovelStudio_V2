# WebnovelStudio V2 — Agent Operating Guide & Architecture Spec

## 1. Project Mission & North Star

**WebnovelStudio V2** is a clean, lightweight, maintainable recreation of `WebnovelGenerator`.

The goal is a **local-first, choice-driven, canon-aware webnovel creation platform** for authors writing serialized web fiction (cultivation, xianxia, progression fantasy, litrpg, sci-fi/fantasy, and translated-register works).

### The Core Problem We Solve
Traditional AI writing tools either dump unconstrained raw prose or act as rigid black boxes. Web novels require:
1. **Long-term Continuity**: Cultivation realms, power levels, character relationship graphs, sect hierarchies, and inventory.
2. **Strict Terminology & Register**: Consistent translated nomenclature (e.g., *Qi*, *Dantian*, *Nascent Soul*), avoiding generic AI idioms.
3. **Structured Pacing**: Micro-hooks, chapter tension curves, cliffhangers, and beat-driven outlines across hundreds of chapters.
4. **Choice-First Steering**: The author stays in control by choosing between generated options (premises, character arcs, chapter beats, prose variations), ranking them, combining them, or editing them before committing.

---

## 2. The Anti-Overengineering Manifesto

`WebnovelGenerator` (V1) suffered from extreme overengineering: 4,000+ line specification files, 25 database migrations with hash chains, multi-phase locking protocols, mirror outbox queues, live-run intent state machines, and desktop webview wrappers that buried the actual writing engine.

`t3code_ref/` is a **local visual/behavior reference** for the model picker. Do not copy its Effect layers, migrations, or orchestration. Match the interaction model; keep V2 simple.

### Invariants for V2
- **Radical Simplicity**: Write the simplest code that solves the actual problem. If a standard SQLite query and an async function do the job, do not build an event-sourced outbox system.
- **Backend-First & UI-Agnostic**: Robust, testable domain logic and clean HTTP APIs. UX stays decoupled so playgrounds can change without rewriting the engine.
- **Inspectable & Hackable**: SQLite (or readable JSON/Markdown). No hidden state hashes.
- **Fail Gracefully, Don't Freeze**: Catch LLM/CLI errors, return clean messages, allow retries. No lease-recovery machinery.
- **No Premature Optimization**: No distributed queues, multi-instance lockfiles, desktop wrappers, or telemetry until there is a proven need.

---

## 3. System Architecture & Tech Stack

```
┌─────────────────────────────────────────────────────────────┐
│                      UI / Clients                           │
│   Model picker playground · REST clients · future UIs       │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTP / JSON / SSE
┌──────────────────────────────▼──────────────────────────────┐
│                    WebnovelStudio Core                      │
│                                                             │
│  ┌───────────────────────┐      ┌────────────────────────┐  │
│  │   Story & Canon Engine│      │    Outlining & Beats   │  │
│  │  (Bible, Chars, World)│      │   (Arcs, Chapters)     │  │
│  └───────────┬───────────┘      └───────────┬────────────┘  │
│              └──────────────┬───────────────┘               │
│                             ▼                               │
│  ┌───────────────────────────────────────────────────────┐  │
│  │                   Context Compiler                    │  │
│  └──────────────────────────┬────────────────────────────┘  │
│                             ▼                               │
│  ┌───────────────────────────────────────────────────────┐  │
│  │              Generation & Polish Pipeline             │  │
│  └──────────────────────────┬────────────────────────────┘  │
│                             ▼                               │
│  ┌───────────────────────────────────────────────────────┐  │
│  │              Model Adapter + CLI Discovery            │  │
│  │  Claude · Codex · Cursor · OpenCode · Grok · HTTP     │  │
│  └──────────────────────────┬────────────────────────────┘  │
│                             ▼                               │
│  ┌───────────────────────────────────────────────────────┐  │
│  │          SQLite + model-catalog-cache.json            │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### Actual stack (do not introduce alternatives without a reason)
- **Runtime**: Node.js, TypeScript (`"type": "module"`).
- **HTTP**: Express.
- **Database**: SQLite via `node:sqlite`. Schema in `src/db/schema.sql`. Default file: `webnovel_studio.db`.
- **Validation**: Zod.
- **Tests**: Vitest (`npm test`). Features must work with the mock provider (no live keys).
- **LLM adapters**: Unified `ModelProvider` (`generateText`, `generateStructured`, `streamText`, optional `listModels`).

### Providers
CLI-first (inherit the author's local login). HTTP adapters exist for headless/server use.

| Kind | IDs | Discovery |
| :--- | :--- | :--- |
| Claude Code CLI | `claude` | Static catalog gated by `claude --version` (Fable / Opus / Sonnet 5) |
| Codex CLI | `codex` | `codex app-server` JSON-RPC `model/list` |
| Cursor Agent CLI | `cursor` | ACP `cursor/list_available_models` |
| OpenCode CLI | `opencode` | `opencode models --verbose` |
| Grok Build CLI | `grok` | Built-in `grok-build` |
| HTTP | `openai`, `anthropic`, `gemini`, `openrouter`, `local` | Provider APIs / OpenAI-compatible |
| Mock | `mock` | Deterministic `mock-gpt4` |

**Studio Codex default:** `gpt-5.6-luna`, Max reasoning, Fast service tier (`flex`). Apply via `applyCodexLunaStandardDefaults` after live Codex discovery; keep it in the offline catalog too.

**Discovery cache:** `GET /api/models` must not probe CLIs on every picker open. Serve the last catalog from disk (`model-catalog-cache.json` beside the DB) and from picker `localStorage`. Live-probe only when there is no cache, the cache is stale (background refresh), or `?refresh=true`.

---

## 4. Core Domain Models & Modules

### 4.1 Project & Story Bible (`src/core/story/`)
- **Project**: `id`, `title`, `slug`, `genre`, `target_language`, `created_at`.
- **Story Bible**: Premise, core conflict, themes, tone/register guidelines, serialization hooks, forbidden tropes.
- **Choice flow**: Generate 3–5 options → caller selects, tweaks, or combines.

### 4.2 Canon & Worldbuilding (`src/core/canon/`)
- **Characters**: Name, aliases, realm/power tier, voice, secrets, goals, status, introduction chapter.
- **World**: Cultivation/magic hierarchy, sects, locations, artifact rankings.
- **Plot threads**: Open mysteries, reader promises, impending confrontations.

### 4.3 Terminology & Register (`src/core/terms/`)
- **Termbase**: Concept ID, original term, official English, pinyin, category, forbidden substitutions (e.g. "Qi" must not become "magic energy").
- **Style DNA / de-AI**: Blacklisted clichés, register rules.

### 4.4 Outline & Chapter Beats (`src/core/outline/`)
- **Arc / volume**: High-level objectives and milestone chapters.
- **Chapter outline**: Number, title, POV, summary, beats (Beginning, Escalation, Climax, Cliffhanger/Hook), active canon entities.

### 4.5 Context Compiler (`src/core/context/`)
Builds the prompt packet for a chapter draft:
1. System: world rules, style bible, locked terms, forbidden tropes.
2. Current state: last 1–3 chapters, active threads.
3. Entity dossiers for characters/locations in this chapter only.
4. Chapter blueprint: beats, target word count, tension goals.

### 4.6 Drafter, Revisor & Auditor (`src/core/draft/`, `src/core/audit/`, `src/core/sync/`)
- Chapter drafter (full-chapter or beat-by-beat).
- L1 deterministic audit (terms, banned phrases, word count).
- L2 LLM consistency audit (voice, continuity).
- Revision tools for selected passages.
- Canon sync **proposes** new facts; the caller commits them.

### 4.7 Export (`src/core/export/`)
Markdown, combined TXT, HTML / EPUB-style export.

### 4.8 Model picker & traits (`src/ui/modelPicker/`)
Playground at `/`, `/model-picker`, `/playground`. This is **not** the full writing UI.

- **Picker**: browse-only sidebar; commit on row click / Enter / Ctrl/⌘+1–9. Cross-provider fuzzy search. Favorites in `localStorage`.
- **Traits**: separate control beside the picker. Reasoning, Fast/service tier, context window, thinking. Ultrathink is a prompt prefix, not a CLI `--effort`. No thinking-token-budget slider.
- **Stacking**: last-clicked picker/traits popover must sit on top (`bringPickerSurfaceToFront`).
- Vanilla TS is the playground implementation; `*.react.tsx` is a twin, keep them in sync when changing behavior.

---

## 5. Implementation Status

Phases 1–6 of the original roadmap exist: SQLite repos, mock + CLI/HTTP providers, story/canon/outline/draft/audit/sync/export, Express REST + SSE, tests.

**Phase 7 (in progress):** model picker playground only. Still missing option boards, beat editor, streaming prose reader, and canon inspector UI.

When adding work, extend these modules. Do not restart the stack or add a second provider/orchestration framework.

---

## 6. Directory Structure

```
WebnovelStudio_V2/
├── AGENTS.md                      # This file
├── README.md                      # Intro and quickstart
├── SPEC.md                        # Deeper technical spec
├── src/
│   ├── index.ts                   # Server entry
│   ├── config/                    # Env, defaults
│   ├── db/                        # SQLite schema, client, repositories
│   ├── core/
│   │   ├── models/                # Domain types & Zod schemas
│   │   ├── providers/             # Adapters, catalogs, discovery cache
│   │   │   └── cli/               # CLI subprocess providers + live discover
│   │   ├── story/ · canon/ · terms/ · outline/
│   │   ├── context/ · draft/ · audit/ · sync/ · export/
│   ├── server/                    # Express app, REST, SSE
│   └── ui/modelPicker/            # Playground picker + traits
└── tests/
    ├── unit/
    └── integration/
```

Ignored locally (do not commit): `node_modules/`, `dist/`, `*.db`, `model-catalog-cache.json`, `t3code_ref/`, and third-party clones under `Research/` (keep `Research/RESEARCH.md`).

---

## 7. Guidelines for AI Agents Working on this Codebase

1. **Verify Before Coding**: Read the relevant models, schemas, and tests first.
2. **Keep Interfaces Clean**: Focused functions, explicit arguments, clear return types.
3. **Avoid Boilerplate Traps**: Do not add abstraction layers when one function is enough. No Effect, outboxes, or intent state machines.
4. **Mock Provider First**: Every feature must be testable without live API keys or installed CLIs.
5. **Preserve User Autonomy**: Generation produces candidates; the user/caller selects what becomes canon.
6. **CLI picker behavior**: Live-discover, then fall back to `src/core/providers/modelCatalog.ts`. Cache the last catalog. Do not put reasoning/thinking controls inside the model list.
7. **Codex defaults**: Luna + Max + Fast unless the user explicitly picks something else.
8. **Commands**: `npm test` and `npx tsc --noEmit` before claiming a change works. `npm run dev` serves `http://127.0.0.1:3000/`.
