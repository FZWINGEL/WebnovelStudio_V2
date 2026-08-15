# WebnovelStudio V2 — Agent Operating Guide & Architecture Spec

## 1. Project Mission & North Star

**WebnovelStudio V2** is a clean, lightweight, maintainable recreation of `WebnovelGenerator`.

The goal is to build a **local-first, choice-driven, canon-aware webnovel creation platform** for authors writing serialized web fiction (cultivation, xianxia, progression fantasy, litrpg, sci-fi/fantasy, and translated-register works).

### The Core Problem We Solve
Traditional AI writing tools either dump unconstrained raw prose or act as rigid black boxes. Web novels require:
1. **Long-term Continuity**: Complex cultivation realms, power levels, character relationship graphs, sect hierarchies, and inventory.
2. **Strict Terminology & Register**: Consistent translated nomenclature (e.g., *Qi*, *Dantian*, *Nascent Soul*), avoiding cheesy generic AI idioms.
3. **Structured Pacing**: Micro-hooks, chapter tension curves, cliffhangers, and beat-driven outlines across hundreds of chapters.
4. **Choice-First Steering**: The author stays in control by choosing between generated options (premises, character arcs, chapter beats, prose variations), ranking them, combining them, or editing them before committing.

---

## 2. The Anti-Overengineering Manifesto

`WebnovelGenerator` (V1) suffered from extreme overengineering: 4,000+ line specification files, 25 database migrations with hash chains, multi-phase locking protocols, mirror outbox queues, live-run intent state machines, and desktop webview wrappers that buried the actual writing engine.

### Invariants for V2:
- **Radical Simplicity**: Write the simplest code that solves the actual problem. If a standard SQLite query and an async function do the job, do not build an event-sourced outbox system.
- **Backend-First & UI-Agnostic**: Build a robust, testable, modular backend with clean APIs first. Keep the UX layer decoupled so we can experiment with different UI prototypes (React, Svelte, minimal HTML/HTMX, or CLI).
- **Inspectable & Hackable**: Data should be stored cleanly in SQLite (or readable JSON/Markdown). Authors and developers should be able to open the database or files directly without fear of corrupting hidden state hashes.
- **Fail Gracefully, Don't Freeze**: Catch LLM errors, return clean error messages, and allow retries without complex lease-recovery machinery.
- **No Premature Optimization**: Do not add distributed queues, multi-instance lockfiles, desktop window wrappers, or complex telemetry until there is a proven need.

---

## 3. System Architecture & Tech Stack

```
┌─────────────────────────────────────────────────────────────┐
│                      UI / Clients                           │
│   (Web Playground / React / Svelte / CLI / REST API)        │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTP / JSON API
┌──────────────────────────────▼──────────────────────────────┐
│                    WebnovelStudio Core                      │
│                                                             │
│  ┌───────────────────────┐      ┌────────────────────────┐  │
│  │   Story & Canon Engine│      │    Outlining & Beats   │  │
│  │  (Bible, Chars, World)│      │   (Arcs, Chapters)     │  │
│  └───────────┬───────────┘      └───────────┬────────────┘  │
│              │                              │               │
│              └──────────────┬───────────────┘               │
│                             ▼                               │
│  ┌───────────────────────────────────────────────────────┐  │
│  │                   Context Compiler                    │  │
│  │  (Gathers Canon + Termbase + Recent Beats + Rules)    │  │
│  └──────────────────────────┬────────────────────────────┘  │
│                             ▼                               │
│  ┌───────────────────────────────────────────────────────┐  │
│  │              Generation & Polish Pipeline             │  │
│  │  (Beat Drafting, Tone Enforcement, Consistency Audit) │  │
│  └──────────────────────────┬────────────────────────────┘  │
│                             │                               │
│  ┌──────────────────────────▼────────────────────────────┐  │
│  │                   Model Adapter Layer                 │  │
│  │    (OpenAI, Anthropic, Gemini, OpenRouter, Ollama)    │  │
│  └──────────────────────────┬────────────────────────────┘  │
│                             │                               │
│  ┌──────────────────────────▼────────────────────────────┐  │
│  │                   Persistence Store                   │  │
│  │                  (SQLite + Raw Files)                 │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### Recommended Technology Choices:
- **Language/Runtime**: Node.js or Deno / Bun (TypeScript).
- **Database**: SQLite (via `better-sqlite3` or `node:sqlite`). Simple table schemas, standard indexes, clean repository functions.
- **LLM Client**: Lightweight unified provider adapter supporting:
  - OpenAI (GPT-4o, o1, etc.)
  - Anthropic (Claude 3.5 Sonnet, Claude 3.7)
  - Google Gemini (Gemini 2.0 Flash / Pro)
  - OpenRouter (DeepSeek R1, Llama 3, Qwen)
  - Local LLMs (Ollama / vLLM OpenAI-compatible endpoints)
  - Deterministic Mock Provider (for instant zero-cost testing)
- **Validation**: Zod for type-safe inputs and structured JSON outputs from LLMs.

---

## 4. Core Domain Models & Modules

### 4.1 Project & Story Bible (`src/core/story/`)
- **Project**: Basic metadata (`id`, `title`, `slug`, `genre`, `target_language`, `created_at`).
- **Story Bible**: Premise, core conflict, themes, tone/register guidelines, serialization hooks, forbidden tropes/taboos.
- **Choice Flow**: Generator outputs 3–5 distinct premise/bible concepts $\rightarrow$ User selects, tweaks, or combines.

### 4.2 Canon & Worldbuilding (`src/core/canon/`)
- **Characters**: Name, aliases, cultivation realm/power tier, personality traits, voice/dialogue quirks, secrets, goals, status (alive/dead), introduction chapter.
- **World Rules & Systems**: Magic/cultivation hierarchy, sects/factions, geography/locations, artifact/resource rankings.
- **Plot Threads & Foreshadowing**: Open mysteries, promises made to the reader, impending confrontations.

### 4.3 Terminology & Register (`src/core/terms/`)
- **Termbase Entry**: Concept ID, Chinese/original term, official English translation, pinyin, category (Technique, Realm, Item, Sect), forbidden substitutions (e.g., ensure "Qi" is not translated as "magic energy").
- **Style DNA & De-AI Rules**: Blacklisted clichés ("a testament to...", "eyes widened in shock", "little did he know"), sentence variety requirements, pacing controls.

### 4.4 Outline & Chapter Beats (`src/core/outline/`)
- **Story Arc / Volume**: High-level arc objectives and milestone chapters.
- **Chapter Outline**: Chapter number, title, POV character, summary, structured beats (Beginning, Escalation, Climax, Cliffhanger/Hook), key events, active canon entities.

### 4.5 Context Compiler (`src/core/context/`)
The brain of the system: builds the optimal prompt context for each chapter draft:
1. **System Prompt**: World rules, style bible, locked termbase substitutions, forbidden tropes.
2. **Current State**: Summary of preceding 1–3 chapters, active plot threads.
3. **Entity Dossiers**: Details of only the characters and locations appearing in this chapter.
4. **Chapter Blueprint**: The exact sequence of beats to execute, target word count, and tension goals.

### 4.6 Drafter, Revisor & Auditor (`src/core/draft/` & `src/core/audit/`)
- **Chapter Drafter**: Generates chapter prose beat-by-beat or full-chapter matching the compiled context.
- **Consistency Auditor**:
  - Deterministic checks (detecting unused/misspelled terms, missing beats, word count deviations).
  - LLM-assisted checks (character voice drift, continuity contradictions).
- **Prose Polisher**: Interactive revision tools (expand scene, tighten dialogue, add sensory detail, translate register).
- **Canon Sync**: Automatically proposes new characters, items, or realm breakthroughs introduced in the draft to update the Canon store.

### 4.7 Export & Assembly (`src/core/export/`)
- Export clean Markdown, single combined TXT, HTML, or standard EPUB book format.

---

## 5. Development Roadmap & Milestones

Agents working on this repository should implement features step-by-step in the following order:

### Phase 1: Foundation & Storage
1. Setup TypeScript project with clean config, scripts, and testing harness (`vitest` or `node:test`).
2. Implement SQLite database schema and clean CRUD repositories for Projects, Story Bibles, Canon Entities, Termbases, Outlines, Chapters, and Drafts.
3. Add seed data and deterministic Mock LLM Provider for unit testing.

### Phase 2: Model Adapter & Prompt System
1. Unified `ModelProvider` interface (`generateText`, `generateStructured`, `streamText`).
2. Implement providers: Mock, OpenAI, Anthropic, Gemini, OpenRouter, and Local (Ollama).
3. Prompt template management with Zod schema validation for structured outputs.

### Phase 3: Story Planning & Canon Workflows
1. **Premise / Story Bible Generator**: Generate options $\rightarrow$ Select / Edit.
2. **World & Character Generator**: Generate character dossiers and realm hierarchies $\rightarrow$ Store in Canon.
3. **Termbase & Glossary Manager**: CRUD and auto-extraction of terminology.
4. **Arc & Chapter Beat Outliner**: Generate multi-chapter beat sheets.

### Phase 4: Context Compilation & Chapter Drafting
1. **Context Compiler**: Intelligent token-budgeted prompt assembler.
2. **Chapter Drafter**: Generate high-quality prose following the beat sheet. Support single-pass or beat-by-beat streaming generation.
3. **Chapter Versioning**: Store iterations, drafts, and approved final versions simply.

### Phase 5: Auditing, Canon Sync & Polish
1. **L1 Deterministic Auditor**: Term compliance, word counts, banned phrases regex scanner.
2. **L2 LLM Consistency Auditor**: Plot hole detection and voice consistency check.
3. **Canon Synchronizer**: Extract newly minted facts from approved chapters back into the Canon DB.
4. **Revision Tools**: Re-drafting selected passages or polishing tone.

### Phase 6: HTTP REST API & Server
1. Fast, lightweight HTTP API (e.g. Express / Fastify / Hono) exposing endpoints for all core workflows.
2. Server-Sent Events (SSE) for streaming chapter drafting to clients.
3. Integration test suite verifying end-to-end story generation from premise to chapter 10.

### Phase 7: UX Experimentation & Frontend Playgrounds
1. Lightweight web frontend to test different interaction models:
   - Option board for brainstorming (Premise / Characters / World).
   - Dynamic beat editor.
   - Live streaming distraction-free prose reader/editor with inline AI assistant actions.
   - Canon & Terminology inspector panel.
2. Export module (EPUB, Markdown, TXT).

---

## 6. Directory Structure Convention

```
WebnovelStudio_V2/
├── AGENTS.md                  # This file - Core rules, design & guide
├── README.md                  # Project intro and quickstart
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts               # Server entry point
│   ├── config/                # Environment, defaults, model configs
│   ├── db/                    # SQLite connection, schema, queries
│   │   ├── schema.sql         # Clean, readable SQL DDL
│   │   ├── client.ts          # Database connection
│   │   └── repositories/      # Clean repository functions (project, canon, outline, etc.)
│   ├── core/                  # Pure domain logic (Framework agnostic)
│   │   ├── models/            # Domain TypeScript types & Zod schemas
│   │   ├── providers/         # LLM provider adapters (Mock, OpenAI, Anthropic, Gemini, etc.)
│   │   ├── story/             # Story bible, premise generation & selection
│   │   ├── canon/             # Characters, locations, cultivation rules, lore
│   │   ├── terms/             # Termbase, glossary, register rules, style DNA
│   │   ├── outline/           # Arcs, chapters, beat sheets
│   │   ├── context/           # Context compiler (assembles LLM prompts)
│   │   ├── draft/             # Chapter drafting & generation pipelines
│   │   ├── audit/             # Deterministic & LLM consistency checks
│   │   └── export/            # Markdown, EPUB, TXT exporters
│   ├── server/                # HTTP API layer
│   │   ├── app.ts             # App setup & middleware
│   │   └── routes/            # REST & streaming endpoints
│   └── ui/                    # (Optional/Future) Frontend web client or prototype
└── tests/                     # Unit, integration, and E2E tests
    ├── unit/
    ├── integration/
    └── fixtures/
```

---

## 7. Guidelines for AI Agents Working on this Codebase

1. **Verify Before Coding**: Read relevant models, schemas, and tests before making changes.
2. **Keep Interfaces Clean**: Keep functions focused, arguments explicit, and return types clear.
3. **Avoid Boilerplate Traps**: Do not create 5 abstraction layers when 1 function is enough.
4. **Mock Provider First**: Always ensure features can be tested end-to-end using the mock provider without requiring live API keys.
5. **Preserve User Autonomy**: The system is choice-first. Generation produces suggestions/candidates; the user or caller selects what becomes canon.
