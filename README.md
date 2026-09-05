# WebnovelStudio V2

A local-first writing prototype for serialized web fiction, built with Node.js, TypeScript, Express, and SQLite. Story Setup generates candidates; the author commits a choice. Chapter Desk supports planning, prose editing, drafting, audit, approval, settlement, and continuation.

The current implementation and safety fixes are described in [`CURRENT_STATE_REVIEW.md`](CURRENT_STATE_REVIEW.md). Mock workflows are tested locally; live-provider and long-manuscript acceptance remain separate validation work.

## Quickstart

Use Node.js 24 LTS with `node:sqlite`; `.node-version` pins the validation runtime. [Node release support](https://nodejs.org/en/about/previous-releases).

```bash
npm ci
npm run dev
```

Open [Studio](http://127.0.0.1:3000/). The shell links to Story Setup, Chapter Desk, Review Ledger, Reader, and Playground. The standalone model picker remains at [Model Picker](http://127.0.0.1:3000/model-picker).

For a compiled build:

```bash
npm run build
npm start
```

The build copies CSS and the database schema into `dist/`. The entry point is `dist/src/index.js`.

Optional environment variables: `PORT` (3000), `HOST` (127.0.0.1), `DATABASE_PATH`, `DEFAULT_PROVIDER` (claude), and `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY` for HTTP adapters. Set `DEFAULT_PROVIDER=mock` for deterministic generation without credentials.

## Current workflow

- **Story Setup:** premise, character, world, terminology, arc, thread, and chapter-plan candidates remain separate from authoritative state. Explicit commits preserve revision history.
- **Chapter Desk:** select a complete plan candidate, edit beats, commit the plan, draft a chapter or individual beats, and edit prose with sequenced autosave. Saving a revision creates an immutable draft; autosave updates the working copy.
- **Generation:** durable runs retain provider, model, traits, and exact request messages. Chapter operations also retain context receipts. Stop targets an active run; interrupted drafts retain available output. Draft resume uses the recorded context, options, mode, and beat snapshot.
- **Review:** deterministic L1 and provider-backed L2 audits have separate status. Approval requires a complete draft and current audit evidence or applicable waivers. Repair produces a new candidate.
- **Settlement:** the selected provider analyzes approved prose. Proposals require exact quoted evidence and a current source draft. Accepting proposals commits revisions. A manually supplied actual summary also requires an approved draft. Continue checks settlement and the target chapter's continuity boundary; reconciliation explicitly clears a resolved dirty range.
- **Reader/export:** Markdown, TXT, and HTML use approved drafts. An incomplete project requires explicit partial export and reports omissions. EPUB packaging is not implemented.
- **Local data:** eight ordered migrations upgrade SQLite. Backup captures committed SQLite data, including WAL pages. Restore validates a staged database, preserves a recovery copy, and reopens the connection. Restore waits for active generation to finish.

The context compiler currently uses accepted summaries from the preceding two chapters. It omits prior prose, and pinned thread metadata does not yet imply that thread text is injected into the prompt. The 20-chapter fixture is deterministic contract coverage, not an evaluation of novel quality.

## Models and traits

CLI adapters use local login: Claude Code (`claude`), Codex (`codex`), Cursor Agent (`agent` / `cursor-agent`), OpenCode (`opencode`), and Grok Build. HTTP adapters support Anthropic, OpenAI, Gemini, OpenRouter, and an OpenAI-compatible local endpoint. The mock catalog provides `mock-gpt4`.

The persistent shell picker selects the model; reasoning, Fast tier, context window, and thinking are separate traits controls. Favorites persist locally. The Studio Codex default is GPT-5.6 Luna, Max reasoning, Fast (`flex`). Explicit selections take precedence.

`GET /api/models` serves the cached catalog and refreshes stale data in the background. `?refresh=true` requests live discovery. The disk cache is stored beside the database as `model-catalog-cache.json`.

## API entry points

All routes below are under `/api`. Source route modules contain the complete catalog.

| Area | Routes |
| --- | --- |
| Projects/setup | `GET/POST /projects`, `GET /projects/:id/setup-checklist` |
| Candidate generation | `POST /projects/:id/bible/generate`, `/canon/generate-characters`, `/canon/generate-world`, `/termbase/extract`, `/arcs/generate`, `/threads/generate`, `/outline/generate` |
| Candidate history/commit | `GET /projects/:id/options`, `POST /projects/:id/options/commit` |
| Chapter Desk | `GET /chapters/:id/desk`, `POST /chapters/:id/desk/plan`, `POST /chapters/:id/desk/write` |
| Working copies/revisions | `PUT /chapters/:id/working-plan`, `PUT /chapters/:id/working-prose`, `POST /chapters/:id/plan/commit`, `POST /chapters/:id/draft-revisions` |
| Run control | `GET /runs/:id`, `POST /runs/:id/stop`, `POST /runs/:id/resume` |
| Audit/approval | `POST /chapters/:id/audits/l1`, `POST /drafts/:id/audits/l2`, `POST /drafts/:id/approve` |
| Settlement/continuity | `POST /chapters/:id/settlement`, `POST /chapters/:id/settlement/manual-summary`, `POST /chapters/:id/continue`, `POST /projects/:id/continuity/reconcile` |
| Review/export | `GET /projects/:id/review-ledger`, `GET /projects/:id/export?format=markdown\|txt\|html` |
| Local data | `GET /studio/backup`, `POST /studio/restore` (SQLite bytes) |

The combined audit, `sync-canon`, and ungated `apply-proposal` routes return 410 with their replacements. Generation routes accept provider/model/traits; a caller-supplied `runId` enables Stop while the request is pending. A resumed draft uses its queued replacement run ID.

## Development and validation

```bash
npm test
npx tsc --noEmit
npx playwright install chromium
npm run test:browser
npm run build
npm run test:package
```

Vitest covers unit and integration contracts, including restore failure recovery, immutable replay, partial output, settlement evidence, and transaction rollback. Playwright launches an isolated mock server for real browser workflows. Browser tests do not use the author's database.

GitHub Actions runs these checks on Windows and Ubuntu, including dependency auditing and a compiled-server smoke check from a temporary working directory. Run `npm audit` locally to check dependencies. The `qs` override pins 6.16.0 because Express 4 and body-parser currently constrain it to the affected 6.15 line; reassess the override when those upstream ranges admit the patched version. [Upstream advisory](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g).

The default database is `webnovel_studio.db` in the working directory. Local databases, backups, dependencies, compiled output, model caches, and browser test artifacts are ignored by Git.

## Documentation and layout

Authority order: [`AGENTS.md`](AGENTS.md) engineering rules; [`UX_WORKFLOW.md`](UX_WORKFLOW.md) target workflow; source and tests for implemented behavior; this README for current capabilities; [`SPEC.md`](SPEC.md) for the stable technology/domain baseline. Completed task checkboxes alone do not prove acceptance.

- `src/db/`: schema, ordered migrations, and repositories.
- `src/core/`: story/canon/planning, providers, context, drafting, audit, settlement, and export.
- `src/server/`: Express REST and SSE.
- `src/ui/`: Studio, Setup, Desk, Ledger, Reader, and picker; vanilla implementations and React twins.
- `tests/`: unit, integration, and browser tests.

## V3 research and proposal

V2 remains the implemented Node.js application. The [Rust desktop rewrite proposal](V3_RUST_REWRITE_PROPOSAL.md), [confirmed product requirements](PRODUCT.md), [new research](NewResearch/Research1.txt), and [architecture refinement prompt](docs/v3/CHATGPT_PRO_ARCHITECTURE_PROMPT.md) describe future V3 work; no Rust rewrite has been implemented here.

MIT. See [`LICENSE`](LICENSE).
