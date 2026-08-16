# WebnovelStudio V2

A local-first backend and model-picker playground for serialized web fiction. The intended writing UX (choice-first Chapter Desk, settlement, Stop, audits bound to exact revisions) is specified in [`UX_WORKFLOW.md`](UX_WORKFLOW.md) and is **not** implemented yet.

Authors stay in control of the *target* product: generation produces candidates, and a human commit makes canon. Several current generate routes still write authoritative rows immediately — see below.

---

## Documentation authority

When documents disagree:

1. **`AGENTS.md`** — engineering constraints.
2. **`UX_WORKFLOW.md`** — target product and backend contract.
3. **Source and tests** — what the code actually does today.
4. **`README.md`** — this file: current user-visible capabilities only.
5. **`SPEC.md`** — stable technology and domain baseline, not the workflow contract.

---

## What works today

1. **Model picker playground** — t3code-style picker at `/` with live CLI discovery for Claude, Codex, Cursor, OpenCode, and Grok. Reasoning, Fast tier, and related options live in a separate traits menu. This is the shipped UI.
2. **REST & SSE API** — Express JSON API plus Server-Sent Events for streaming chapter drafts. Several write paths are mutation-first (arcs, outlines, term extract, unconditional approve). Do not build the Chapter Desk against them until `UX_WORKFLOW.md` Phase 0A–0E lands.
3. **Choice-first islands** — Premise, character, and world generate/select persist `generation_options`. Regenerating premises currently **deletes** prior option rows, including the committed one. Arc, outline, and term extract routes write canon on generate.
4. **SQLite + mock-first tests** — Local database, deterministic `mock` provider, `npm test` without live keys.

Plot-thread rows, beat-coverage audit, token-budgeted context, and a migration runner are specified as *target* behavior, not current behavior.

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
├── UX_WORKFLOW.md            # Target product / backend contract
├── SPEC.md                   # Tech and domain baseline
├── LICENSE                   # MIT
├── src/
│   ├── index.ts              # Server entry
│   ├── config/               # Env, defaults
│   ├── db/                   # SQLite schema, client, repositories
│   ├── core/                 # Domain logic (providers, story, canon, draft, audit, export)
│   ├── server/               # Express REST + SSE
│   └── ui/modelPicker/       # Playground picker + traits UI
└── tests/                    # Unit and integration tests
```

SQLite is created at `webnovel_studio.db` in the working directory (override with `DATABASE_PATH`). The last model catalog is stored beside it as `model-catalog-cache.json`. There is no migration runner yet; `initializeSchema` only executes `schema.sql`.

---

## API Catalog

Current routes. Several mutate on generate; that is the gap `UX_WORKFLOW.md` closes, not a feature.

### Projects & Story Planning
- `GET /api/projects` — List all projects
- `POST /api/projects` — Create project
- `GET /api/projects/:id` — Get project & active story bible
- `POST /api/projects/:id/bible/generate` — Generate premise options (**deletes** prior premise rows)
- `POST /api/projects/:id/bible/select` — Commit chosen premise option

### Canon & Termbase
- `GET /api/projects/:id/canon` — List canon entities
- `POST /api/projects/:id/canon/generate-characters` — Generate character candidates
- `POST /api/projects/:id/canon/select-character` — Commit character into canon
- `POST /api/projects/:id/canon/generate-world` — Generate worldbuilding entities
- `POST /api/projects/:id/canon/select-world` — Commit world entity into canon
- `GET /api/projects/:id/termbase` — List termbase entries
- `POST /api/projects/:id/termbase/extract` — Extract terms and **write them immediately**

### Outlines & Chapters
- `GET /api/projects/:id/outline` — Get arcs and chapter tree
- `POST /api/projects/:id/arcs/generate` — Generate story arcs (**writes `story_arcs` immediately**)
- `POST /api/projects/:id/outline/generate` — Generate chapter beat sheets (**creates/overwrites chapters**)
- `GET /api/chapters/:id` — Get chapter details, beats, and drafts

### Context Compilation & Drafting
- `GET /api/chapters/:id/context` — Preview compiled prompt context (concatenated strings; not an immutable receipt)
- `POST /api/chapters/:id/draft` — Generate chapter prose
- `GET /api/chapters/:id/draft/stream` — Stream prose via SSE (**no abort path**)
- `POST /api/drafts/:id/audit` — Run L1 & L2; L2 failure can still report `passed`
- `POST /api/drafts/:id/approve` — Approve draft (**no audit/waiver/revision checks**)
- `POST /api/drafts/:id/sync-canon` — Propose new canon facts (ephemeral JSON)
- `POST /api/projects/:id/canon/apply-proposal` — Commit a proposal to canon
- `POST /api/drafts/revise` — Polish a selected passage (returns a string; writes nothing)

### UI, Models & Export
- `GET /` / `/model-picker` / `/playground` — Model picker playground
- `GET /api/models` — Discovered model catalog (`?refresh=true` to re-probe CLIs)
- `GET /api/health` — Service health
- `GET /api/projects/:id/export?format=markdown|txt|html` — Export; falls back to the **newest** draft when none is approved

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

MIT. See [`LICENSE`](LICENSE).
