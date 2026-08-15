# WebnovelStudio V2 — Technical & Domain Specification (SPEC.md)

## 1. System Overview & Core Goals

**WebnovelStudio V2** is a lightweight, maintainable, local-first backend and writing engine for serialized long-form web fiction (cultivation, xianxia, progression fantasy, litrpg, sci-fi/fantasy, and translated-register works).

### 1.1 Core Principles
1. **Choice-First Authoring**: The human author steers the story by choosing between structured generation candidates (premises, character arcs, plot beats, prose variants), ranking them, combining them, or manually editing them before locking them into canon.
2. **Canon-Aware Continuity**: State, characters, cultivation realms/power systems, sects, relationships, and inventory are tracked in a clean SQLite database and injected into prompts via an intelligent **Context Compiler**.
3. **Strict Terminology & Style DNA**: Enforces authentic translated registers (e.g., *Qi*, *Dantian*, *Nascent Soul*) without generic AI clichés ("eyes widened in shock", "a testament to...").
4. **Radical Simplicity**: Avoids overengineering (no distributed queues, no 25-migration hash chains, no complex lease locks). Data is transparent, hackable, and inspectable.
5. **UI-Agnostic Backend**: Clean REST and Server-Sent Events (SSE) streaming API allowing rapid experimentation across different frontend designs (React, Svelte, minimal HTML/HTMX, CLI).

---

## 2. Architecture & Module Boundaries

```
src/
├── config/             # Runtime config, model configurations, environment variables
├── db/                 # SQLite connection, migration runner, SQL schema, repositories
│   ├── schema.sql      # Canonical SQLite DDL
│   ├── client.ts       # Database singleton & transaction helpers
│   └── repositories/   # Clean CRUD repositories (project, canon, outline, chapter, etc.)
├── core/               # Pure domain logic (completely decoupled from HTTP / UI)
│   ├── models/         # TypeScript types & Zod schemas
│   ├── providers/      # LLM provider adapters (Mock, OpenAI, Anthropic, Gemini, OpenRouter, Ollama)
│   ├── story/          # Premise generator, story bible manager, genre rules
│   ├── canon/          # Characters, locations, power systems, lore, plot threads
│   ├── terms/          # Termbase, glossary, register rules, style DNA & de-AI scanner
│   ├── outline/        # Arc planner, chapter beat generator, tension curve
│   ├── context/        # Context compiler & token budgeting engine
│   ├── draft/          # Chapter drafter (single-pass & beat-by-beat streaming), revision engine
│   ├── audit/          # Deterministic L1 auditor & LLM L2 consistency auditor
│   ├── sync/           # Canon auto-synchronizer (extracting new facts from approved drafts)
│   └── export/         # Markdown, combined TXT, and EPUB exporters
├── server/             # HTTP REST API & SSE streaming layer
│   ├── app.ts          # Express / Fastify / Hono app setup & middleware
│   ├── routes/         # Endpoint handlers for all core workflows
│   └── sse.ts          # SSE streaming helper
└── index.ts            # Application bootstrap & entry point
```

---

## 3. Database Schema Specification (SQLite)

The database uses standard SQLite with foreign key enforcement and WAL mode for high performance and zero corruption risk.

```sql
-- PRAGMA foreign_keys = ON;
-- PRAGMA journal_mode = WAL;

-- Projects: Root container for a novel
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    genre TEXT NOT NULL DEFAULT 'cultivation',
    sub_genre TEXT,
    target_language TEXT NOT NULL DEFAULT 'en',
    inspiration_tradition TEXT NOT NULL DEFAULT 'translated_cultivation',
    summary TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Story Bibles: High-level narrative blueprint and constraints
CREATE TABLE IF NOT EXISTS story_bibles (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    premise TEXT NOT NULL,
    core_conflict TEXT NOT NULL,
    themes TEXT NOT NULL, -- JSON array of strings
    tone_guidelines TEXT NOT NULL,
    target_audience TEXT,
    serialization_hooks TEXT, -- JSON array of long-term hooks/mysteries
    forbidden_tropes TEXT, -- JSON array of strings
    version INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Canon Entities: Characters, Sects, Locations, Cultivation Realms, Artifacts, Rules
CREATE TABLE IF NOT EXISTS canon_entities (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category TEXT NOT NULL, -- 'character', 'location', 'faction', 'realm', 'item', 'rule'
    name TEXT NOT NULL,
    aliases TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
    pinyin TEXT,
    power_level TEXT, -- e.g. "Core Formation Mid-Stage", "Tier 3 Knight"
    power_rank INTEGER DEFAULT 0,
    role TEXT, -- e.g. "Protagonist", "Antagonist", "Mentor", "Sect Elder"
    personality_traits TEXT NOT NULL DEFAULT '[]', -- JSON array
    voice_description TEXT,
    secrets TEXT NOT NULL DEFAULT '[]', -- JSON array
    goals TEXT NOT NULL DEFAULT '[]', -- JSON array
    status TEXT NOT NULL DEFAULT 'alive', -- 'alive', 'dead', 'unknown', 'sealed'
    attributes TEXT NOT NULL DEFAULT '{}', -- JSON object for arbitrary structured data
    introduced_in_chapter INTEGER,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_canon_project_category ON canon_entities(project_id, category);
CREATE INDEX IF NOT EXISTS idx_canon_name ON canon_entities(project_id, name);

-- Termbase: Strict terminology, translation register, and forbidden substitutions
CREATE TABLE IF NOT EXISTS termbase (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL, -- e.g. "nascent-soul", "qi-gathering"
    category TEXT NOT NULL, -- 'cultivation_realm', 'technique', 'herb_pill', 'organization', 'general'
    source_term TEXT, -- Chinese / Original term (e.g. "元婴")
    english_translation TEXT NOT NULL, -- Official translation (e.g. "Nascent Soul")
    pinyin TEXT, -- (e.g. "Yuanying")
    forbidden_substitutions TEXT NOT NULL DEFAULT '[]', -- e.g. ["Infant Soul", "Origin Baby"]
    required_context_note TEXT,
    is_locked BOOLEAN NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_termbase_concept ON termbase(project_id, concept_id);

-- Plot Threads: Active narrative arcs, promises, foreshadowing, and mysteries
CREATE TABLE IF NOT EXISTS plot_threads (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'main_plot', -- 'main_plot', 'sub_plot', 'character_arc', 'mystery'
    status TEXT NOT NULL DEFAULT 'open', -- 'open', 'progressing', 'resolved', 'dropped'
    introduced_chapter INTEGER NOT NULL DEFAULT 1,
    target_resolution_chapter INTEGER,
    resolved_in_chapter INTEGER,
    notes TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Story Arcs (Volumes / Major Sagas)
CREATE TABLE IF NOT EXISTS story_arcs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    arc_number INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    goals TEXT NOT NULL DEFAULT '[]', -- JSON array
    start_chapter INTEGER NOT NULL,
    end_chapter INTEGER,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_arcs_project_number ON story_arcs(project_id, arc_number);

-- Chapters: Outlines, Beat Sheets, and Metadata
CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    arc_id TEXT REFERENCES story_arcs(id) ON DELETE SET NULL,
    chapter_number INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    pov_character_id TEXT REFERENCES canon_entities(id),
    target_word_count INTEGER NOT NULL DEFAULT 2000,
    tension_level INTEGER NOT NULL DEFAULT 5, -- 1 to 10
    cliffhanger_hook TEXT,
    beats TEXT NOT NULL, -- JSON array of { id, order, instruction, expected_characters, target_words }
    key_events TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
    active_canon_ids TEXT NOT NULL DEFAULT '[]', -- JSON array of canon_entities.id
    active_plot_thread_ids TEXT NOT NULL DEFAULT '[]', -- JSON array of plot_threads.id
    status TEXT NOT NULL DEFAULT 'outlined', -- 'outlined', 'drafting', 'audited', 'approved'
    approved_draft_id TEXT, -- points to chapter_drafts(id)
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chapters_number ON chapters(project_id, chapter_number);

-- Chapter Drafts: Iterations, prose variations, and version history
CREATE TABLE IF NOT EXISTS chapter_drafts (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 1,
    prose TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    model_name TEXT NOT NULL,
    temperature REAL DEFAULT 0.7,
    generation_time_ms INTEGER DEFAULT 0,
    audit_summary TEXT, -- JSON summary of L1 & L2 audit results
    is_approved BOOLEAN NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_drafts_chapter ON chapter_drafts(chapter_id, version);

-- Generation Options: Stores candidate choices before author commitment (Choice-First Architecture)
CREATE TABLE IF NOT EXISTS generation_options (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    stage TEXT NOT NULL, -- 'premise', 'character', 'world_rule', 'outline', 'beats', 'draft'
    reference_id TEXT, -- e.g. chapter_id if stage='draft' or 'beats'
    option_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT,
    payload TEXT NOT NULL, -- JSON data representing the candidate
    is_selected BOOLEAN NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_gen_options ON generation_options(project_id, stage, reference_id);
```

---

## 4. Domain Data Contracts (Zod Schemas & TypeScript Types)

### 4.1 Story Bible Schema
```typescript
import { z } from "zod";

export const StoryBibleSchema = z.object({
  premise: z.string().min(20).max(2000),
  core_conflict: z.string().min(20).max(1000),
  themes: z.array(z.string().min(2).max(100)).min(1),
  tone_guidelines: z.string().min(10).max(1000),
  target_audience: z.string().max(200).optional(),
  serialization_hooks: z.array(z.string().min(5).max(300)),
  forbidden_tropes: z.array(z.string().min(3).max(200)),
});
export type StoryBible = z.infer<typeof StoryBibleSchema>;
```

### 4.2 Canon Entity Schema
```typescript
export const CanonEntityCategory = z.enum([
  "character",
  "location",
  "faction",
  "realm",
  "item",
  "rule"
]);

export const CanonEntitySchema = z.object({
  id: z.string().uuid().optional(),
  category: CanonEntityCategory,
  name: z.string().min(1).max(100),
  aliases: z.array(z.string()).default([]),
  pinyin: z.string().optional(),
  power_level: z.string().optional(),
  power_rank: z.number().int().default(0),
  role: z.string().optional(),
  personality_traits: z.array(z.string()).default([]),
  voice_description: z.string().optional(),
  secrets: z.array(z.string()).default([]),
  goals: z.array(z.string()).default([]),
  status: z.enum(["alive", "dead", "unknown", "sealed"]).default("alive"),
  attributes: z.record(z.unknown()).default({}),
  introduced_in_chapter: z.number().int().positive().optional(),
});
export type CanonEntity = z.infer<typeof CanonEntitySchema>;
```

### 4.3 Termbase Entry Schema
```typescript
export const TermbaseEntrySchema = z.object({
  id: z.string().uuid().optional(),
  concept_id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  category: z.enum([
    "cultivation_realm",
    "technique",
    "herb_pill",
    "organization",
    "general"
  ]),
  source_term: z.string().optional(),
  english_translation: z.string().min(1).max(100),
  pinyin: z.string().optional(),
  forbidden_substitutions: z.array(z.string()).default([]),
  required_context_note: z.string().optional(),
  is_locked: z.boolean().default(true),
});
export type TermbaseEntry = z.infer<typeof TermbaseEntrySchema>;
```

### 4.4 Chapter Beat & Outline Schema
```typescript
export const ChapterBeatSchema = z.object({
  id: z.string(),
  order: z.number().int().min(1),
  instruction: z.string().min(5).max(1000),
  expected_characters: z.array(z.string()).default([]),
  target_words: z.number().int().min(100).max(5000),
  emotional_beat: z.string().optional(),
});
export type ChapterBeat = z.infer<typeof ChapterBeatSchema>;

export const ChapterOutlineSchema = z.object({
  chapter_number: z.number().int().positive(),
  title: z.string().min(1).max(150),
  summary: z.string().min(10).max(2000),
  pov_character_name: z.string(),
  target_word_count: z.number().int().min(500).max(10000).default(2000),
  tension_level: z.number().int().min(1).max(10).default(5),
  cliffhanger_hook: z.string().max(500).optional(),
  beats: z.array(ChapterBeatSchema).min(1).max(20),
  key_events: z.array(z.string()).min(1),
  active_canon_names: z.array(z.string()),
  active_plot_threads: z.array(z.string()).default([]),
});
export type ChapterOutline = z.infer<typeof ChapterOutlineSchema>;
```

---

## 5. Model Provider Architecture

The model adapter layer provides a single, unified interface for all supported LLM engines:

### 5.1 Provider Interface
```typescript
export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionOptions {
  model?: string;
  temperature?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  top_p?: number;
  stop?: string[];
  response_format?: { type: "json_object" };
  reasoningEffort?: "low" | "medium" | "high"; // OpenAI o1, o3-mini
  thinkingBudget?: number; // Anthropic Claude 3.7 & Gemini 2.0 thinking
}

export interface StreamCallbacks {
  onToken?: (token: string) => void;
  onThinkingToken?: (token: string) => void;
  onError?: (err: Error) => void;
  onComplete?: (fullText: string) => void;
}

export interface ModelProvider {
  name: string;
  generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string>;
  generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T>;
  streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string>;
}
```

### 5.2 Supported Providers & Modern Model Catalog
1. **MockProvider**: Returns realistic deterministic JSON/prose for instant testing without API costs or internet.
2. **AnthropicProvider**: Supports `claude-3-7-sonnet-20250219` (with extended hybrid reasoning via `thinking: { type: "enabled", budget_tokens }` and `thinking_delta` streaming), `claude-3-5-sonnet-20241022`, and `claude-3-5-haiku-20241022`.
3. **OpenAIProvider**: Supports `o3-mini`, `o1`, `gpt-4o`, `gpt-4o-mini`, and `gpt-4.5-preview` with automatic reasoning model detection, `reasoning_effort`, and `max_completion_tokens`.
4. **GeminiProvider**: Supports `gemini-2.0-flash`, `gemini-2.0-pro`, and `gemini-2.0-flash-thinking-exp-01-21` with `responseMimeType: "application/json"` and `thinkingConfig`.
5. **OpenRouterProvider**: Supports `deepseek/deepseek-r1` (with `include_reasoning`), `deepseek/deepseek-chat`, `meta-llama/llama-3.3-70b-instruct`, and `qwen/qwen-2.5-72b-instruct`.
6. **LocalProvider**: OpenAI-compatible adapter for local endpoints (Ollama `llama3.3`, `deepseek-r1:14b`, `qwen2.5:32b`, LM Studio, vLLM).

---

## 6. Context Compiler Engine (`src/core/context/`)

The **Context Compiler** is the core intelligence of the writing system. It prevents hallucinations, continuity drift, and memory bloat by building a strictly budgeted, highly relevant prompt packet for any given chapter.

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Context Compiler Pipeline                       │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Core Directives: World rules + Tone/Register + Forbidden Clichés    │
│ 2. Termbase Glossary: Locked translations & forbidden substitutions   │
│ 3. Chapter Blueprint: Target word count, POV, beat sequence & tension  │
│ 4. Preceding Continuity: Summaries of the last 1–3 chapters            │
│ 5. Active Entity Dossiers: Power tiers, traits, secrets of active cast │
│ 6. Open Plot Threads: Active mysteries & foreshadowing hooks to advance│
└────────────────────────────────────────────────────────────────────────┘
```

### 6.1 Token Budget Allocation (Default 8,000 Prompt Token Budget)
| Section | Description | Target Tokens | Priority |
| :--- | :--- | :--- | :--- |
| **System Directives** | Genre register, translation tone, de-AI forbidden phrases | ~600 tokens | Tier 1 (Mandatory) |
| **Termbase Glossary** | Exact terms & forbidden translations relevant to chapter | ~400 tokens | Tier 1 (Mandatory) |
| **Chapter Blueprint** | Sequence of beats with word limits and POV instruction | ~800 tokens | Tier 1 (Mandatory) |
| **Entity Dossiers** | Filtered details of characters and locations present in beats | ~1,200 tokens | Tier 2 (High) |
| **Recent Continuity** | Summary of immediate prior chapter(s) and cliffhanger status | ~1,000 tokens | Tier 2 (High) |
| **Plot Threads** | Active promises/mysteries to address in this chapter | ~400 tokens | Tier 3 (Medium) |
| **Prose Style Examples** | Few-shot style exemplars of desired prose rhythm | ~600 tokens | Tier 4 (Optional) |

---

## 7. Chapter Drafting, Revision & Streaming Pipeline

### 7.1 Single-Pass vs. Beat-by-Beat Generation
WebnovelStudio V2 supports two drafting modes:
1. **Single-Pass Streaming**: Generates the complete chapter prose in one continuous stream while adhering to all beats in order.
2. **Beat-by-Beat Steered Drafting**: Generates prose for Beat 1 $\rightarrow$ Pauses or automatically proceeds to Beat 2 using Beat 1's actual generated prose as preceding context. This enables author micro-steering for critical climaxes.

### 7.2 De-AI Style DNA Enforcement
The drafter prompt injects negative constraints against standard AI webnovel clichés:
- **Forbidden Phrases**: *"a testament to...", "eyes widened in shock", "little did he know", "air grew thick with tension", "couldn't help but feel", "a mixture of awe and fear", "it was as if time stood still"*.
- **Sentence Structure Rules**: Demands varied sentence lengths, concrete sensory details (scent of burning talismans, cold dampness of spiritual stone caves) over abstract declarations of emotion, and punchy dialogue rhythm.

---

## 8. Quality Assurance, Auditing & Canon Sync

### 8.1 L1 Deterministic Auditor (Zero Cost, Instant)
Runs deterministically without model calls:
1. **Termbase Compliance**: Verifies that official English renderings (e.g. *"Nascent Soul"*) are used whenever concepts appear, and flags forbidden substitutions (e.g. *"Origin Baby"*).
2. **Word Count Compliance**: Verifies actual word count is within $\pm 15\%$ of the target word count.
3. **Cliché / Forbidden Phrase Scanner**: Scans for banned AI phrases using regex.
4. **Beat Coverage**: Checks if key named events from the beat sheet have corresponding passages in the prose.

### 8.2 L2 Consistency Auditor (Model-Assisted)
A lightweight model pass that audits:
1. **Power Level & Cultivation Consistency**: Did a character perform a feat beyond their established realm?
2. **Character Voice Drift**: Did a haughty Young Master speak with modern colloquial slang?
3. **Plot Continuity**: Were items or techniques used that the character does not possess in canon?

### 8.3 Canon Sync Engine
When an author approves a chapter draft:
1. The **Canon Sync Engine** scans the text for newly introduced characters, locations, items, or realm breakthroughs.
2. It generates a diff proposal (e.g. *"Protagonist Xiao Chen broke through from Foundation Establishment Layer 9 to Core Formation Early Stage"*).
3. The author accepts or rejects each proposal before updating the canonical database.

---

## 9. HTTP REST & Streaming API Specification

All endpoints return JSON responses formatted as `{ "success": boolean, "data"?: any, "error"?: string }`.

### 9.1 Projects & Story Planning
- `POST /api/projects`: Create a new project.
  - Body: `{ title: string, genre: string, target_language?: string, inspiration_tradition?: string }`
- `GET /api/projects`: List all projects.
- `GET /api/projects/:id`: Get project details and active story bible.
- `POST /api/projects/:id/bible/generate`: Generate 3–5 premise/bible options.
- `POST /api/projects/:id/bible/select`: Commit a chosen story bible option.

### 9.2 Canon & Termbase
- `GET /api/projects/:id/canon`: List all canon entities (filter by `category`).
- `POST /api/projects/:id/canon`: Create or manually edit a canon entity.
- `POST /api/projects/:id/canon/generate`: Generate character or worldbuilding candidates.
- `GET /api/projects/:id/termbase`: List all terms in the termbase.
- `POST /api/projects/:id/termbase`: Add or update a termbase entry.
- `POST /api/projects/:id/termbase/extract`: Auto-extract terms from an existing outline or draft.

### 9.3 Outlines & Chapters
- `GET /api/projects/:id/outline`: Get full arc and chapter outline tree.
- `POST /api/projects/:id/outline/generate`: Generate an outline for a range of chapters (e.g. Chapters 1–10).
- `PUT /api/chapters/:id`: Update chapter metadata, beats, or summary.
- `GET /api/chapters/:id`: Get chapter details, beats, and drafts.

### 9.4 Context Compilation & Drafting
- `GET /api/chapters/:id/context`: Compile and preview the exact prompt context packet.
- `POST /api/chapters/:id/draft`: Start chapter generation.
  - Body: `{ model?: string, temperature?: number, mode?: "single_pass" | "beat_by_beat" }`
- `GET /api/chapters/:id/draft/stream`: Server-Sent Events (SSE) streaming endpoint for live chapter prose generation.
- `POST /api/drafts/:id/audit`: Run L1 and L2 audits on a specific draft.
- `POST /api/drafts/:id/approve`: Approve a draft as the canonical chapter prose.
- `POST /api/drafts/:id/sync-canon`: Analyze approved draft and propose updates to Canon Entities.

### 9.5 Exporting
- `GET /api/projects/:id/export?format=markdown`: Export project chapters as individual Markdown files or a zip.
- `GET /api/projects/:id/export?format=txt`: Export full book as a single `.txt` file.
- `GET /api/projects/:id/export?format=epub`: Export book as an `.epub` file.

---

## 10. Verification, Testing & Quality Gates

The codebase must maintain high reliability with simple, robust automated tests:

1. **Unit Tests**:
   - SQLite Repositories CRUD testing (in-memory SQLite).
   - Termbase regex compliance & L1 Audit scanner tests.
   - Context Compiler token allocation and assembly logic.
   - Zod schema validation tests for all stages.
2. **Integration Tests (Mock Provider)**:
   - Full story lifecycle end-to-end test: Create Project $\rightarrow$ Generate Bible Option $\rightarrow$ Create Characters $\rightarrow$ Generate Outline $\rightarrow$ Compile Context $\rightarrow$ Draft Chapter 1 $\rightarrow$ Audit $\rightarrow$ Approve & Sync Canon $\rightarrow$ Export to Markdown.
   - Zero API key dependency; runs in seconds via `npm test`.

---

## 11. UX Experimentation & Frontend Strategy

Because the backend is UI-agnostic and delivers clean REST/SSE endpoints, frontend development can experiment with multiple interaction paradigms:

1. **The Choice Board UI**: Card-based interface for brainstorming premises, characters, and plot hooks with side-by-side comparison and combining tools.
2. **The Dynamic Beat Studio**: Visual beat sequencer where authors can drag-and-drop beats, adjust word budgets, and preview chapter tension graphs.
3. **The Distraction-Free Chapter Workspace**: Split-pane writing interface featuring real-time SSE streaming, live word count metrics, inline AI rewrite tools, and an active canon sidebar inspector.
4. **The Canon & World Codex**: Searchable visual graph and entity cards showing cultivation realms, sect hierarchies, and character relationship webs.
