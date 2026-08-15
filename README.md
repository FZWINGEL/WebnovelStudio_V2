# WebnovelStudio V2

A local-first, choice-driven, canon-aware webnovel creation platform for serialized web fiction (cultivation, xianxia, progression fantasy, litrpg, sci-fi/fantasy, and translated-register works).

Authors stay in control: generation produces options, and you choose, rank, combine, or edit before anything becomes canon.

---

## Key Features

1. **Choice-First Authoring** — Premises, characters, world entities, beats, and prose are generated as candidates. Nothing is locked until you select it.
2. **Canon-Aware Continuity** — Characters, realms, sects, plot threads, and inventory live in SQLite and are injected into prompts by the context compiler.
3. **Terminology & Style DNA** — Locked translations (*Qi*, *Dantian*, *Nascent Soul*) plus a de-AI phrase scanner for register consistency.
4. **CLI-First Model Picker** — t3code-style picker with live discovery for Claude, Codex, Cursor, OpenCode, and Grok. Reasoning, Fast tier, and related options live in a separate traits menu.
5. **UI-Agnostic REST & SSE API** — Express JSON API plus Server-Sent Events for streaming chapter drafts.

---

## Quickstart

```bash
npm install
npm run dev
```

Then open:

- Model picker playground: [http://127.0.0.1:3000/](http://127.0.0.1:3000/) (also `/model-picker`)
- Health: [http://127.0.0.1:3000/api/health](http://127.0.0.1:3000/api/health)

```bash
npm test
npm run build
```

Optional environment variables: `PORT` (default `3000`), `HOST` (default `127.0.0.1`), `DATABASE_PATH`, `DEFAULT_PROVIDER` (default `claude`), and the usual `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` / `OPENROUTER_API_KEY` if you use HTTP providers instead of CLIs.

---

## Model Picker

The playground at `/` is a composer-style model + traits control, not the full writing UI.

- **Browse** providers from the icon rail; **commit** a model with a row click, Enter, or Ctrl/⌘+1–9.
- Search is fuzzy and crosses every discovered provider.
- Favorites persist in `localStorage`.
- **Traits** (reasoning effort, Fast/service tier, context window, thinking) are a separate menu. The last-clicked popover stacks on top.
- **Codex default:** GPT-5.6 Luna, Max reasoning, Fast (`flex`) service tier.
- **Discovery:** `GET /api/models` probes installed CLIs once, then reuses a disk cache (and a picker `localStorage` snapshot) so later opens are instant. Pass `?refresh=true` to probe again.

Log into the CLIs you want to use (`claude auth login`, `codex login`, `agent login`, and so on). The mock provider works with no keys.

---

## Layout

```
WebnovelStudio_V2/
├── AGENTS.md                 # Agent operating guide
├── SPEC.md                   # Technical specification
├── src/
│   ├── index.ts              # Server entry
│   ├── config/               # Env, defaults
│   ├── db/                   # SQLite schema, client, repositories
│   ├── core/                 # Domain logic (providers, story, canon, draft, audit, export)
│   ├── server/               # Express REST + SSE
│   └── ui/modelPicker/       # Playground picker + traits UI
└── tests/                    # Unit and integration tests
```

SQLite is created at `webnovel_studio.db` in the working directory (override with `DATABASE_PATH`). The last model catalog is stored beside it as `model-catalog-cache.json`.

---

## API Catalog

### Projects & Story Planning
- `GET /api/projects` — List all projects
- `POST /api/projects` — Create project
- `GET /api/projects/:id` — Get project & active story bible
- `POST /api/projects/:id/bible/generate` — Generate premise/bible options
- `POST /api/projects/:id/bible/select` — Commit chosen premise option

### Canon & Termbase
- `GET /api/projects/:id/canon` — List canon entities
- `POST /api/projects/:id/canon/generate-characters` — Generate character candidates
- `POST /api/projects/:id/canon/select-character` — Commit character into canon
- `POST /api/projects/:id/canon/generate-world` — Generate worldbuilding entities
- `POST /api/projects/:id/canon/select-world` — Commit world entity into canon
- `GET /api/projects/:id/termbase` — List termbase entries
- `POST /api/projects/:id/termbase/extract` — Auto-extract terms from text

### Outlines & Chapters
- `GET /api/projects/:id/outline` — Get arcs and chapter tree
- `POST /api/projects/:id/arcs/generate` — Generate story arcs/volumes
- `POST /api/projects/:id/outline/generate` — Generate chapter beat sheets
- `GET /api/chapters/:id` — Get chapter details, beats, and drafts

### Context Compilation & Drafting
- `GET /api/chapters/:id/context` — Preview compiled prompt context
- `POST /api/chapters/:id/draft` — Generate chapter prose
- `GET /api/chapters/:id/draft/stream` — Stream prose via SSE
- `POST /api/drafts/:id/audit` — Run L1 & L2 consistency audits
- `POST /api/drafts/:id/approve` — Approve draft as final chapter text
- `POST /api/drafts/:id/sync-canon` — Propose new canon facts from a draft
- `POST /api/projects/:id/canon/apply-proposal` — Commit a proposal to canon
- `POST /api/drafts/revise` — Polish a selected passage

### UI, Models & Export
- `GET /` / `/model-picker` / `/playground` — Model picker playground
- `GET /api/models` — Discovered model catalog (`?refresh=true` to re-probe CLIs)
- `GET /api/health` — Service health
- `GET /api/projects/:id/export?format=markdown|txt|html` — Export the novel

---

## Providers

### CLI (uses your local login; no API keys)

| Provider | Command | Notes |
| :--- | :--- | :--- |
| Claude Code | `claude` | Catalog is version-gated (Fable / Opus / Sonnet 5) |
| Codex | `codex` | Live `model/list` via app-server; studio default is **GPT-5.6 Luna · Max · Fast** |
| Cursor Agent | `agent` / `cursor-agent` | ACP `cursor/list_available_models` |
| OpenCode | `opencode` | `opencode models --verbose` |
| Grok Build | `grok` | Built-in `grok-build` |

### HTTP / local

| Provider | Typical models | Notes |
| :--- | :--- | :--- |
| Anthropic | Claude Sonnet / Opus 5 | Direct API |
| OpenAI | GPT-5.x | Direct API |
| Gemini | Gemini 2.x / 3.x | Direct API |
| OpenRouter | Routed slugs | Multi-provider |
| Local (Ollama / vLLM) | OpenAI-compatible `/v1` | Private, no cloud |
| Mock | `mock-gpt4` | Deterministic tests, no network |

---

## License

MIT
