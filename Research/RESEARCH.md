# Research synthesis: LLM-assisted web-novel systems

**Prepared:** 2026-08-15 · **Corpus:** 33 local clones under `Research/` · **Audience:** WebnovelStudio V2 implementers.

This file is a decision document, not a literature review. It tells V2 what to keep, what to add, and what to refuse. Per-repo proof lives in the linked `report.md` files. Upstream READMEs are claims until a report found source, tests, or runtime evidence.

### How to read this

- **Five minutes:** [Executive answer](#executive-answer), then [V2 gap map](#v2-gap-map-current-code-vs-corpus).
- **Implementation:** [Primary references](#primary-references-read-these-first), [Ranked recommendations](#ranked-recommendations-for-webnovelstudio-v2), [Phased plan](#phased-practical-adoption-plan).
- **Deep dive:** [Pipeline comparison](#end-to-end-pipeline-comparison) and the named local reports. Do not start from the full corpus table.

### Contents

1. [Executive answer](#executive-answer)
2. [V2 gap map](#v2-gap-map-current-code-vs-corpus)
3. [Primary references](#primary-references-read-these-first)
4. [Methodology, scope, date, and caveats](#methodology-scope-date-and-caveats)
5. [Corpus and provenance](#corpus-and-provenance)
6. [Architecture-family taxonomy](#architecture-family-taxonomy)
7. [End-to-end pipeline comparison](#end-to-end-pipeline-comparison)
8. [LLM providers, routing, and structured output](#llm-providers-routing-and-structured-output)
9. [Context, canon, RAG, and foreshadowing](#context-canon-rag-and-foreshadowing)
10. [Author control and choice-first behavior](#author-control-and-choice-first-behavior)
11. [Persistence, recovery, and streaming](#persistence-recovery-and-streaming-comparison)
12. [Quality, audit, and revision](#quality-audit-and-revision)
13. [Chinese versus English patterns](#chinese-versus-english-web-novel-patterns)
14. [Test, maturity, and evidence](#test-maturity-and-evidence-assessment)
15. [Failure modes and rejected patterns](#repeated-failure-modes-and-rejected-patterns)
16. [Ranked recommendations](#ranked-recommendations-for-webnovelstudio-v2)
17. [Phased plan](#phased-practical-adoption-plan)
18. [Repo-by-repo findings](#repo-by-repo-concise-findings)
19. [Limitations](#research-limitations)

## Executive answer

The 33 cloned repositories converge on a useful, small core: seed a story bible, plan a bounded chapter/beat, compile a selective context packet, generate a draft, run objective checks, offer a revision, and only then commit accepted text and canon. The implementations judged strongest in this review make that sequence visible and resumable. They do not rely on the model remembering an entire book or on a single “autonomous novel” prompt.

For WebnovelStudio V2, the highest-value ideas are:

1. Keep a sequential, staged chapter loop with explicit artifacts and an author-controlled acceptance boundary.
2. Keep `ModelProvider` small but real: text, structured output, optional streaming, capability metadata, bounded retry/cancellation, and usage/error normalization.
3. Compile a hard-bounded context packet from typed canon, active entities, locked terminology, beats, open obligations, recent summaries, and a short previous tail. Treat retrieval as an optional, observable enrichment.
4. Store generated alternatives as candidates/proposals. Do not let a summary, fact extractor, or “memory” prompt silently rewrite authoritative canon.
5. Make deterministic audits hard to bypass and LLM review evidence-bearing. Allow one bounded repair attempt, preserve the original, and expose unresolved quality debt.
6. Use SQLite transactions plus one small generation/checkpoint record for recovery. Do not import distributed queues, lease protocols, event-sourced outboxes, or a graph database before a measured need exists.

The corpus also gives clear negative guidance. README feature breadth is frequently ahead of source, “RAG” often means lexical or prompt-selected context, streaming is sometimes an unused helper or progress stream, and “multi-agent” may mean a handoff file rather than a running agent. Several projects accept malformed/free-form JSON, write generated state directly over the previous version, retry forever, or expose provider keys in a browser. V2 should explicitly reject those patterns.

## V2 gap map (current code vs corpus)

Phases 1–6 already exist: SQLite domain tables, mock + CLI/HTTP providers, story/canon/outline/draft/audit/sync/export, Express REST, and a draft SSE path. The playground UI is Phase 7. The research below is therefore **hardening and filling seams**, not a greenfield rewrite.

“Lease” in the corpus (especially AI-Novel-Writer) means a **frozen per-run config receipt**: model id, endpoint fingerprint, capabilities, output limits. That is compatible with V2. It is **not** the distributed lease-recovery / lockfile machinery that `AGENTS.md` rejects.

| V2 concern | Already present (2026-08-15) | Gap the corpus still justifies | Do not copy |
|---|---|---|---|
| Choice-first candidates | `generation_options` plus commit helpers for premise/character/world | Persist beat/prose alternatives the same way; add explicit `combine`/`edit` mutations; never auto-select on generation failure | Autopilot that writes canon when a step “succeeds” |
| Context packet | `ContextCompiler` with bible/register, last-2 summaries, active entities, full termbase, beats | Precedence (hard facts → author intent → plan → task); previous **prose tail** not only summaries; include open `plot_threads`; record source IDs and truncation; Chinese-aware length, not `chars/4`; stop dumping secrets into writer prompts; stop injecting the **entire** termbase when only chapter-active terms are needed | Full-bible / full-corpus dumps; LLM-chosen “RAG” as the only retrieval |
| Provider contract | `ModelProvider` with text/structured/stream/`listModels?`; Mock is first-class; capability flags exist | Return usage, finish/error reason, request id; timeout/cancellation on the interface; one bounded structured-output repair; freeze a run receipt of model/endpoint/capabilities | One adapter per story stage; host-CLI as the only provider; browser keys |
| Structured output | Zod on several generators; `json.extractor` fallback | Treat raw provider JSON as untrusted until Zod; persist raw response on failure; reject incomplete canon payloads instead of coercing | Regex/fence parsing as the canon writer |
| Canon sync | `CanonSyncEngine.analyzeDraftForCanonUpdates` returns proposals; `applyProposal` is a separate call | Persist proposals as rows with evidence/source chapter; do not apply from a route without an explicit accept; extend deltas to threads/terms, not only entities | Silent `StateWriteback` / auto-merge of summaries into canon |
| Audit | L1 terms/clichés/word-count; L2 LLM consistency; results stuffed into `chapter_drafts.audit_summary` | Make L1 fail closed on locked-term violations; require quoted evidence on L2; cap one repair; store findings as rows so debt is queryable; never set `passed` when the reviewer failed to parse | Detector percentages as originality proof |
| Recovery | Draft versions in SQLite; option rows | `generation_runs` (status, stage, attempt, cancel, input revision, checkpoint, error); transactional finalization of accepted prose; retryable derived projections by hash | RabbitMQ, Celery, Neo4j, event-sourced outboxes, worker meshes |
| Streaming | `GET /chapters/:id/draft/stream` emits `token` / `completed` / `draft_saved` / `error` / `done` | Named event contract (`started`, `delta`, `progress`, `warning`, `failed`, `cancelled`, `done`); `AbortController` through Express → provider; save partials as candidates, never as approved drafts | UI stop that does not abort the provider |
| Serial-fiction policy | `plot_threads` (`open`/`progressing`/`resolved`/`dropped`); termbase with forbidden substitutions | Evidence + setup/target window on threads; overdue warnings as deterministic L1; locale-aware prompts/parsers/budgets, not an English toggle | Cultivation wording hardcoded into every prompt |
| Tests | Mock-backed workflow from premise through export | Crash/resume, malformed structured repair, SSE cancel, stale revision, Chinese/English parity, projection replay; stop auto-applying the first canon proposal in the happy-path test | Treating unit parser tests as a full-book proof |

The highest-leverage next slices, in order: (1) persist canon/thread proposals, (2) `generation_runs` + cancel, (3) tighten the context compiler, (4) fail-closed L1 + evidence-bearing L2, (5) locale-aware length/term audits.

## Primary references (read these first)

These eight reports cover the invariants V2 should reimplement. The other twenty-five are supporting evidence, cautionary tales, or too heavy to imitate.

| Read first | Why it is the analogue | What to ignore |
|---|---|---|
| [ainovel-cli](./voocel--ainovel-cli/report.md) | Clearest role routing, layered context, frozen pending-commit recovery | Filesystem protocol and Go TUI surface |
| [InkOS](./Narcooo--inkos/report.md) | Closest TypeScript/ESM local engine: context precedence, CHANGES, atomic truth, stream timeout | AGPL-3.0-only; do not copy code |
| [AI_novel](./tyxben--AI_novel/report.md) | Explicit propose/accept facade, ledger, mockable client, resumable scenes | Auto-applied fact writeback |
| [show-me-the-story](./Nigh--show-me-the-story/report.md) | Small local server: bilingual prompts, foreshadow ledger, SSE, quote revision | Unbounded retries; file-only persistence |
| [AI-Novel-Writing-Assistant](./ExplosiveCoderflome--AI-Novel-Writing-Assistant/report.md) | Closest Node/Express/SQLite backend; context assembler excludes full bible/RAG from writer prompts | Multi-projection orchestration; AGPL |
| [NovelForge](./RhythmicWave--NovelForge/report.md) | Schema-backed cards and preview/apply before canon | Electron/Neo4j/workflow-run complexity; AGPL; plaintext keys |
| [Novel Creator Skill](./leenbj--novel-creator-skill/report.md) | Chinese serial gates: anti-resolution, cooldown, beat sheets, proposal artifacts | External-agent handoff as “implemented provider” |
| [oh-story-claudecode](./worldwonderer--oh-story-claudecode/report.md) | Compact tracking authority, outline-before-prose, character-count gates | Host CLI owns retries/usage/cancel; V2 must not |

Useful secondary reads when a specific seam is in scope: [AI-Novel-Writer](./EthanYoQ--AI-Novel-Writer/report.md) (run receipts and fail-closed drafts; GPL), [Tianming](./zy-zmc--tianming-novel-ai-writer/report.md) (immutable fact snapshots / CHANGES), [Dramatica-Flow](./ydsgangge-ux--dramatica-flow/report.md) (knowledge boundaries + L1 then L2), [AuthorAgent](./Ckokoski--AuthorAgent/report.md) (phase-aware context budgets; MIT), [SAGA](./Lanerra--saga/report.md) (checkpoint/content-hash split — conceptually, not Neo4j).

## Methodology, scope, date, and caveats

This synthesis was prepared on 2026-08-15 from the 33 local clones under `Research/`. A same-day revision added a V2 gap map against `src/db/schema.sql`, `src/core/providers/types.ts`, `src/core/context/context.compiler.ts`, `src/core/sync/canon.sync.ts`, and `src/server/routes/draft.routes.ts`, plus a table-of-contents, a primary-reference shortlist, and a correction: AuthorAgent’s 396-pass / 3-collection-failure result had been copied onto AI-Novel-Writer. Each clone was pinned at the commit recorded in its local `report.md`; the origin URL and full commit are repeated in the corpus table below. Every report was read in full, including its evidence boundary, implementation findings, tests, license notes, and lessons. The reports are the primary evidence; upstream README wording is treated as a claim unless the report found corroborating source, tests, or runtime evidence.

The research question was deliberately narrow: prior projects that use LLMs to create, plan, revise, or support Chinese- or English-language web novels and long-form fiction. The first wave used live web/GitHub searches including `AI novel generator LLM`, `AI webnovel generator LLM`, `AI 小说 生成 长篇小说 LLM`, `小说 创作 AI 大模型`, `novel generator`, and `AI 小说 创作`. A second discovery wave started from GitHub’s [`ai-writing` topic](https://github.com/topics/ai-writing), then expanded through adjacent GitHub topics and searches for `AI novel`, `webnovel`, `long novel`, `story writing`, `novel writer`, `LLM fiction`, and Chinese equivalents. That pass added the 15 repositories marked by reports created in the second wave, including InkOS, NovelForge-adjacent systems, skill-host workflows, recurrent-memory prototypes, and several newer local-first studios. Candidates were included when the repository contained a substantive runnable system, workflow implementation, or unusually inspectable long-form skill/pipeline. Thin one-file demos, prompt-only collections, non-LLM generators, visual-novel engines, and near-duplicate forks were excluded. The final 33 are a curated convenience sample chosen for direct relevance and architectural diversity, not an exhaustive or statistically representative sample.

The corpus includes desktop apps, browser editors, CLIs, file-based pipelines, and server-shaped prototypes because architecture trade-offs are part of the question. It is not a benchmark of generated prose. The clones are shallow point-in-time snapshots, so none supports a reliable history or maintenance trend claim. Maliang is intentionally pinned to release tag `1.0.0` because its default branch is documentation-only while the release tag contains the source.

Evidence levels used here:

- **Implementation-backed:** source paths, schemas, tests, or observable persistence were inspected.
- **Partial/prototype:** meaningful source exists, but important paths are incomplete, untested, or clearly marked as early-stage.
- **README/design claim:** the feature is described but not supported by the checked-out implementation.

No live provider calls, paid API calls, browser sessions, or cross-repository quality benchmark were performed as part of this synthesis. Several reports ran local tests; many could not because dependencies or language toolchains were unavailable. Test counts and historical run claims below are evidence about repository contents or documentation, not a common acceptance test.

Comparative labels are reviewer judgments, not measured scores. **Very high relevance** means direct overlap with at least four V2 concerns (chapter workflow, typed/provider boundary, canon/context, author control, recovery/audit) with implementation evidence; **high** means strong evidence in two or three; **medium** means a useful but narrower or prototype reference. Terms such as “strongest,” “best,” and “closest” mean strongest within this curated corpus for the named dimension, weighing implementation evidence, contract clarity, test surface, simplicity fit, and known failure modes—not popularity or prose quality.

## Corpus and provenance

The local report links are intentionally relative so this artifact remains useful when the research directory is moved with the workspace. “License/source status” distinguishes a committed license from a README badge or missing file; it is not legal advice. Rows are listed in discovery order (first wave, then second). Relevance is not rank order; start from [Primary references](#primary-references-read-these-first).

| Repository | GitHub | Local report | Pinned commit | Language / stack | Architecture family | Relevance | License / source status |
|---|---|---|---|---|---|---|---|
| Deng-m1/MaliangAINovalWriter | [GitHub](https://github.com/Deng-m1/MaliangAINovalWriter) | [report](./Deng-m1--MaliangAINovalWriter/report.md) | `6d7c909e31c2de34d2674ed8e085d62ddebaf6ec` (`1.0.0`) | Flutter/Dart + Spring WebFlux/Java 21 + reactive MongoDB; optional Chroma/RabbitMQ | Hosted full-stack authoring platform | High; strong provider, context, and author-choice evidence, but no unified audit/recovery proof and operationally huge | Apache-2.0 `LICENSE`/`NOTICE`; full release-tag source; static review only |
| EdwardAThomson/NovelWriter | [GitHub](https://github.com/EdwardAThomson/NovelWriter) | [report](./EdwardAThomson--NovelWriter/report.md) | `163581a7ddece0fd4a75f12e8fa848b81480fdf5` | Python, Tkinter, external `llm-backends` | Desktop staged editor / agent shell | Medium; staged planning, provider switching, QA seams | No root `LICENSE`; implementation source, external provider package |
| ExplosiveCoderflome/AI-Novel-Writing-Assistant | [GitHub](https://github.com/ExplosiveCoderflome/AI-Novel-Writing-Assistant) | [report](./ExplosiveCoderflome--AI-Novel-Writing-Assistant/report.md) | `3763cd11af4af379e935a655652e76fe98f7f6af` | TypeScript, pnpm, Express, Prisma/SQLite, Zod, LangChain | Durable production pipeline / chapter runtime | Very high; closest broad backend analogue, but much larger | AGPL-3.0-only; substantial source, tests not run for report |
| guerra2fernando/libriscribe | [GitHub](https://github.com/guerra2fernando/libriscribe) | [report](./guerra2fernando--libriscribe/report.md) | `c4c6ac7fac7c2f9f25769e717ba0836c8a713aa1` | Python, Typer, Pydantic, files, keyword retrieval | CLI specialist-agent pipeline | High; practical staged book loop and narrative facts | README claims MIT, but no license file in clone; implementation source |
| heider-x/vela | [GitHub](https://github.com/heider-x/vela) | [report](./heider-x--vela/report.md) | `366579c6b05c1515efb4cb87647c632c463822bd` | TypeScript, Electron/React, SQLite, LanceDB | Local desktop editor with command workflow | High; draft/review/revision/canon lifecycle | GPL-3.0; source is a shallow one-commit snapshot |
| ilrein/openwrite | [GitHub](https://github.com/ilrein/openwrite) | [report](./ilrein--openwrite/report.md) | `0e9ffd1d7b24b5d1525394317e784e517dd2eb5d` | TypeScript, Bun, React, Hono, Drizzle, D1/SQLite, Tiptap | Web editor + story graph | High for choice/promotion UX; not a full long-form engine | AGPL-3.0; source, early product; 52 tests passed and 9 files failed collection in report environment |
| KazKozDev/NovelGenerator | [GitHub](https://github.com/KazKozDev/NovelGenerator) | [report](./KazKozDev--NovelGenerator/report.md) | `abf86425f769a5e30e60a716754750b1c51eb5f6` | React/Vite, browser localStorage, Gemini SDK | Browser multi-pass prototype | Medium; clear outline approval and specialist stages | Business Source License 1.1; source, no test suite |
| Lanerra/saga | [GitHub](https://github.com/Lanerra/saga) | [report](./Lanerra--saga/report.md) | `865a3912f17b09af9927c0358f9f026020f51673` | Python, LangGraph, Neo4j, SQLite checkpointer, Pydantic | Graph-backed workflow / scene loop | Very high for canon/checkpoint separation, but operationally heavy | Apache-2.0; source, README says not production-ready |
| leenbj/novel-creator-skill | [GitHub](https://github.com/leenbj/novel-creator-skill) | [report](./leenbj--novel-creator-skill/report.md) | `a327428ea26962163f823ad74001243f91bc7738` | Python CLIs, Markdown/JSON, external coding agents | File-based chapter gate / agent handoff | Very high for pacing, gates, proposals, and Chinese serial fiction | No clear top-level license in clone; source scripts plus external-agent handoffs |
| MaoXiaoYuZ/Long-Novel-GPT | [GitHub](https://github.com/MaoXiaoYuZ/Long-Novel-GPT) | [report](./MaoXiaoYuZ--Long-Novel-GPT/report.md) | `107c31e54686947a6d00404e332475a60b66e630` | Python, Gradio/Flask, SSE, chunked writer | Chinese chunk/edit web app | High for Chinese chunk mapping, streaming, and diff acceptance | No `LICENSE` in clone; source prototype; reports exposed credentials |
| Nigh/show-me-the-story | [GitHub](https://github.com/Nigh/show-me-the-story) | [report](./Nigh--show-me-the-story/report.md) | `5cc37e9370f7ceb067c122c80d4daf4b5e876dae` | Go, Svelte, file-based HTTP app, SSE | Local single-user staged server | Very high for Chinese/English prompts, memory, foreshadowing, SSE | MIT; source; Go tests not run because Go unavailable |
| NousResearch/autonovel | [GitHub](https://github.com/NousResearch/autonovel) | [report](./NousResearch--autonovel/report.md) | `d165f267a0ffd34f3b0a70a8a72ac38cb8e4a542` | Python scripts, direct Anthropic HTTP, Markdown/Git | Script pipeline with score-based Git revisions | Medium; useful editorial loop, incomplete fresh-clone path | No `LICENSE`; source incomplete at pinned shallow commit |
| ponysb/91Writing | [GitHub](https://github.com/ponysb/91Writing) | [report](./ponysb--91Writing/report.md) | `df3de0362e8e4028b76dffa78c5bba7b8bbd20a1` | Vue 3/Vite, Pinia, browser localStorage, OpenAI-compatible SSE | Browser-first Chinese editor | Medium; excellent visible streaming, weak canon/persistence | MIT; source frontend-only, no automated tests |
| RhythmicWave/NovelForge | [GitHub](https://github.com/RhythmicWave/NovelForge) | [report](./RhythmicWave--NovelForge/report.md) | `1afac9060bf473a5995680a8a8758fe42fc7c058` | Python, FastAPI, Vue/Electron, SQLModel/SQLite, optional Neo4j | Card/schema workflow + graph/provider services | Very high for schema-first cards and confirm-before-canon | AGPL-3.0; source, broad beta-like surface; one narrow backend test module |
| tyxben/AI_novel | [GitHub](https://github.com/tyxben/AI_novel) | [report](./tyxben--AI_novel/report.md) | `aece5926b7a301fa905f9144ce1cc03ba3683233` | Python, CLI, LangGraph optional, SQLite/files, optional Chroma | Proposal facade + scene pipeline | Very high; explicit choices, ledger, mockable client, resumable chapters | MIT; source, tests/doc baseline not reproduced |
| voocel/ainovel-cli | [GitHub](https://github.com/voocel/ainovel-cli) | [report](./voocel--ainovel-cli/report.md) | `99d3c7391194cf4408572fe7e94468321946a619` | Go, TUI/headless, agentcore/litellm, file store | Deterministic router + Architect/Writer/Editor workers | Very high; strongest contracts, layered context, recoverable commit | Apache-2.0; source, extensive tests not run because Go unavailable |
| XTmingyue/harnessNovel | [GitHub](https://github.com/XTmingyue/harnessNovel) | [report](./XTmingyue--harnessNovel/report.md) | `efd04cc271962f4297dd904c7828f3888628be74` | Python CLI/FastAPI, OpenAI-compatible, files | Reference deconstruction/adaptation pipeline | High for Chinese reference workflows and artifact digests | GPL-3.0; source, no conventional test suite |
| YILING0013/AI_NovelGenerator | [GitHub](https://github.com/YILING0013/AI_NovelGenerator) | [report](./YILING0013--AI_NovelGenerator/report.md) | `f9aefef90b1493c579d7f72547efb4a3d8a0da25` | Python, CustomTkinter, LangChain/OpenAI/Gemini, Chroma | Desktop staged text pipeline | High; clear architecture/blueprint/draft/finalize loop | AGPL-3.0; source; 12 tests and compile check passed, no live run |
| Narcooo/inkos | [GitHub](https://github.com/Narcooo/inkos) | [report](./Narcooo--inkos/report.md) | `8dee4cb2367ec40d986e9a69e4c3ec05e78e79a3` | TypeScript/ESM pnpm monorepo, Node, Markdown + `node:sqlite`, CLI | Governed local agent/pipeline engine | Very high; strong provider boundary, structured CHANGES, temporal facts, atomic truth settlement, review/recovery | AGPL-3.0-only (`package.json`); source-rich; dependencies absent, tests not run |
| worldwonderer/oh-story-claudecode | [GitHub](https://github.com/worldwonderer/oh-story-claudecode) | [report](./worldwonderer--oh-story-claudecode/report.md) | `6af052974fd86fbdbbafce3e363d643221c6ce27` | Markdown skills/agents, shell/Node/Python helpers, local dashboard, host CLIs | Agent-skill host workflow | Very high for Chinese serial-fiction gates, compact tracking transactions, and portable role separation; no in-repo provider | MIT (`LICENSE`); source; dependencies absent, tests not run; live calls delegated to host CLI |
| zy-zmc/tianming-novel-ai-writer | [GitHub](https://github.com/zy-zmc/tianming-novel-ai-writer) | [report](./zy-zmc--tianming-novel-ai-writer/report.md) | `8a38d196647629da8653ec36915f5a8e1ca9eba5` | .NET 8, WPF/MVVM, Semantic Kernel, ONNX Runtime | State-first desktop writer with file-backed recall | High for immutable fact snapshots, mandatory CHANGES, hybrid recall, staged publication, and bounded rewrite | README claims MIT and requests commercial contact; referenced root `LICENSE` is absent; source, no conventional test project found |
| EthanYoQ/AI-Novel-Writer | [GitHub](https://github.com/EthanYoQ/AI-Novel-Writer) | [report](./EthanYoQ--AI-Novel-Writer/report.md) | `ea48b6316bc30e23e1073d73443f32d2516f0fdb` | Electron/React/TypeScript, SQLite, LanceDB, OpenAI-compatible + Gemini | Local desktop command/workflow engine | Very high for bounded generation, frozen model receipts, transactional finalization, outbox/idempotency, and project isolation | GPL-3.0 (`LICENSE`); source; Vitest/browser reliability tests exist in-repo but were not reproduced as a counted suite here; no live-provider proof |
| jackaduma/Recurrent-LLM | [GitHub](https://github.com/jackaduma/Recurrent-LLM) | [report](./jackaduma--Recurrent-LLM/report.md) | `1a857f430efd68f5dfbd65f581191e43a1655f1d` | Python, Gradio, legacy OpenAI/local model loaders, cosine retrieval | Recurrent paragraph-level interactive prototype | Medium; useful editable short memory and three-choice continuation, but no durable chapter/canon layer | MIT (`LICENSE`); source prototype; no tests, persistence, bounded retries, or live proof |
| BiranSama/ReNovel-AI | [GitHub](https://github.com/BiranSama/ReNovel-AI) | [report](./BiranSama--ReNovel-AI/report.md) | `747992c0028e7ccacf2d47a97623e354e7cc4819` | Python, FastAPI, LangChain OpenAI/Gemini, SQLite, Chroma | Rewrite/refinement workbench with RAG and consistency memory | High for context/rewrite/streaming decomposition and rich character state; not a greenfield generator | GPL-3.0 (`LICENSE`); source; 97 test functions found but pytest collection failed on missing dependencies/config |
| Xiaoyangy/novel-studio | [GitHub](https://github.com/Xiaoyangy/novel-studio) | [report](./Xiaoyangy--novel-studio/report.md) | `9da2ff15552e0881f4c832a1fec97291a5b8e5a1` | Go 1.25 CLI, local `agentcore`/LiteLLM replacement, Python dashboard, filesystem runs | CLI-centered multi-agent production engine | Very high for stage receipts, resumable runs, RAG readiness, and explicit plan/render/review/finalize stages | Apache-2.0 (`LICENSE`); 1,226 tracked files/317 Go test files; Go unavailable and no vendor, tests not run |
| remacheybn408-boop/ProseForge | [GitHub](https://github.com/remacheybn408-boop/ProseForge) | [report](./remacheybn408-boop--ProseForge/report.md) | `61a7eeb1e7d0411958d60f1852015ac456ecd9ea` | Python 3.12, FastAPI/React, PostgreSQL or SQLite WAL, Redis/Celery, BlobStore | Web-first durable workflow graph plus agent swarm | Very high for Story Bible facts/promises, review/rewrite proposals, usage, exports, and workflow state; far beyond V2 scale | AGPL-3.0 (`LICENSE`/README); source; Docker-first suite with 266 Python test files, not run in this clone |
| ydsgangge-ux/dramatica-flow | [GitHub](https://github.com/ydsgangge-ux/dramatica-flow) | [report](./ydsgangge-ux--dramatica-flow/report.md) | `e2442f16bdd936029425d9a3fb7a943e24b207fa` | Python/FastAPI, DeepSeek and Ollama-compatible providers, JSON/Markdown files | Causal/emotional/thread-aware pipeline | High for knowledge boundaries, causal links, deterministic + LLM audit, and bounded revision | README says MIT but no root `LICENSE`; source tests exist, pytest collection blocked by missing `python-multipart` |
| lingfengQAQ/webnovel-writer | [GitHub](https://github.com/lingfengQAQ/webnovel-writer) | [report](./lingfengQAQ--webnovel-writer/report.md) | `2041abad78211e29a67a2f0c64b2a97a747dce57` | Claude Code plugin/skills, Python validators, SQLite/BM25/vector projections, Git/local backups | Host-agent workflow with event/projection ledger | Very high for accepted chapter commits, retryable projections, evidence-bearing review, and Chinese serial checks; no standalone provider | GPL-3.0 (`LICENSE` and plugin license); source; roughly 83 test files/709 functions, suite not run due missing deps/config |
| mrigankad/Novel-OS | [GitHub](https://github.com/mrigankad/Novel-OS) | [report](./mrigankad--Novel-OS/report.md) | `1bd4b5725a8225462873571eb9f9d26f5496ae83` | Python/FastAPI, React/Vite, SQLite/files, prompt agents, OpenAI-compatible providers | Local web/CLI multi-agent studio | High for project isolation, staged chapter runs, structured review, snapshots, and recovery; source-backed | MIT (`LICENSE`); targeted pytest run 40 passed; no live-provider proof |
| Ckokoski/AuthorAgent | [GitHub](https://github.com/Ckokoski/AuthorAgent) | [report](./Ckokoski--AuthorAgent/report.md) | `47e9570fb96b9d151a3b1f9c22e3a365eab9bd9c` | Node 22/TypeScript, Express + Socket.IO, `better-sqlite3`/FTS5, file workspace, AI router | Local gateway with skills, memory tiers, research, and revision services | Very high for provider routing, prompt/structured-output paths, cost ledger, memory/search, project isolation, and revision | MIT (`LICENSE`); source; 396 tests passed but 3 suites failed collection in the shared environment; no live-provider proof |
| wzxsph/Novel-Claude | [GitHub](https://github.com/wzxsph/Novel-Claude) | [report](./wzxsph--Novel-Claude/report.md) | `a8c0f6016449b94977a9c8cd67f56fbd96e804df` | Python CLI/REPL, OpenAI-compatible client, Chroma/Zhipu optional, JSON/Markdown | Staged world/volume/chapter pipeline with Skills | High for progressive streaming, RAG entity tracking, chapter state, and review; implementation has resume/rewrite gaps | README badge says MIT; checked-in `LICENSE` is GPL-3.0; source/mock tests present, no live-provider or scale proof |
| iLearn-Lab/NovelClaw | [GitHub](https://github.com/iLearn-Lab/NovelClaw) | [report](./iLearn-Lab--NovelClaw/report.md) | `226d50d3ec284c9cc037c47eb14af39505f9ed74` | Python/FastAPI, SQLite/SQLAlchemy, worker subprocesses, optional Chroma, OpenClaw-style tools | Inspectable worker-run workspace and bounded ReAct controller | High for run artifacts, memory banks, human asks, worker cancellation/timeouts, and fallback drafting; duplicated app surfaces add drift | MIT (`LICENSE`); no tracked automated pytest/unittest suite found; tracked `ISTask.dll` and credential/path risks require review |
| john-paul-ruf/novel-engine | [GitHub](https://github.com/john-paul-ruf/novel-engine) | [report](./john-paul-ruf--novel-engine/report.md) | `4dd8b329350fc2424a9328952ebb61eddbb0fe91` | Electron/React/TypeScript, SQLite WAL, Markdown projects, Claude/Codex/Ollama/HTTP providers | Desktop publishing studio with editorial agents and stream recovery | Very high for editable prompts, bounded auto-draft, voice/context manifests, version history, audits, and export | AGPL-3.0-only (`LICENSE`); roughly 179 test files found, dependencies absent so tests/lint not run |

## Architecture-family taxonomy

The families overlap; a project can be a desktop editor and a graph-backed workflow at the same time.

### 1. Staged file or CLI pipelines

LibriScribe, Autonovel, Novel Creator Skill, HarnessNovel, Long-Novel-GPT, YILING0013, InkOS, Dramatica-Flow, NovelClaw, Novel-Claude, and parts of AI_novel use inspectable Markdown/JSON files as the main boundary. The common shape is foundation → outline → chapter → review/revision → export. InkOS adds a temporal SQLite acceleration index while keeping Markdown truth primary; Dramatica-Flow makes causal links and information boundaries first-class; NovelClaw makes worker runs and memory banks inspectable. This is the easiest family to understand and back up, and it maps well to V2’s local-first mission. Its recurring weakness is multi-file drift: state files, summaries, chapters, and indexes are often updated in separate writes.

### 2. Local desktop or browser authoring surfaces

NovelWriter, Vela, KazKozDev/NovelGenerator, 91Writing, OpenWrite, YILING0013, Tianming Novel AI Writer, AI-Novel-Writer, Novel-OS, AuthorAgent, ProseForge, and Novel Engine put the author in an editor with previews, diffs, or approval screens. These projects show that author-facing visibility is more valuable than an invisible “autopilot” claim. Browser-only variants are easy to start but repeatedly expose keys, use fragile localStorage, or couple business logic to UI state. The newer desktop/local systems add useful safeguards—frozen per-run model receipts, project isolation, encrypted vaults, versioned files, and resumable streams—but also show why V2 should keep the core server/SQLite design smaller than Electron-scale suites.

### 3. Card, graph, or database-backed workspaces

OpenWrite uses a story graph and manuscript chapters; NovelForge uses schema-backed cards and relations; Vela uses explicit canon tables; Biran/ReNovel-AI adds character states and Chroma; Tianming uses immutable fact snapshots and delta categories; ProseForge uses Story Bible facts/promises and durable workflow state; AI-Novel-Writing-Assistant, AI_novel, and SAGA store increasingly rich state in SQLite or Neo4j. Typed records make targeted context and conflict queries possible. The cost is migration and synchronization complexity. SAGA’s Neo4j plus SQLite checkpoint and ProseForge’s PostgreSQL/Redis/Celery deployment are clear examples of useful separation that is too heavy as V2’s starting point.

### 4. Tool-driven or multi-worker orchestration

AI-Novel-Writing-Assistant, SAGA, NovelForge, ainovel-cli, NovelWriter, InkOS, Novel-OS, AuthorAgent, Novel Engine, NovelClaw, and the Novel Creator Skill expose agents, tools, workflow nodes, or external handoffs. The useful invariant is role separation: architect/planner, writer, editor/auditor. InkOS’s writer/observer/settler passes and Novel Engine’s reader/development/revision/copy roles show that permissions and artifact ownership matter more than parallelism. The rejected assumption is that more agents automatically yield better prose. Tool contracts, state boundaries, and explicit routing matter more than agent count.

### 5. Reference-conditioned and Chinese serial-fiction systems

Maliang, HarnessNovel, Long-Novel-GPT, Novel Creator Skill, Nigh, NovelForge, 91Writing, YILING0013, ainovel-cli, InkOS, oh-story-claudecode, Novel-Claude, and Dramatica-Flow contain Chinese web-fiction-specific workflow ideas. Maliang implements streamed next-outline alternatives, golden-opening composition, and a `TomatoWebNovelStrategy`; HarnessNovel deconstructs reference material into cards and patterns; Long-Novel-GPT uses Chinese punctuation-aware chunking; Novel Creator Skill models anti-resolution, event cooldown, and pacing; Nigh and ainovel-cli track foreshadows and state; InkOS adds hooks, anti-AI checks, and Chinese/English lexical retrieval; oh-story-claudecode enforces outline-before-prose and real character counts; Novel-Claude uses entity cards and a 6,000-character target; Dramatica-Flow models knowledge provenance and information boundaries. SAGA is language-agnostic long-form infrastructure, not a Chinese/web-fiction-specific implementation. These domain constraints are valuable, but reference ingestion must include source consent/provenance and must not be confused with originality or “de-AI” legal clearance.

### 6. Host-agent skill packs and recurrent-memory prototypes

oh-story-claudecode and lingfeng/webnovel-writer do not ship a normal provider SDK: they place permissions, prompts, validation scripts, and commit protocols around a host Claude/OpenCode/Codex session. This is a portable way to inherit the author’s login, but streaming, retries, usage accounting, and provider cancellation remain outside the repository. Recurrent-LLM demonstrates a different narrow idea: editable short-term natural-language memory plus cosine retrieval and three continuation choices. Its volatile cookie cache, paragraph-only recurrence, regex parsing, and unbounded retries make it a memory interaction reference, not a canon architecture. V2 should borrow the interaction and commit boundaries while keeping provider behavior inside its own `ModelProvider` contract.

## End-to-end pipeline comparison

| Pipeline pattern | Repositories with evidence | What works | Failure/risk observed | V2 stance |
|---|---|---|---|---|
| Seed → bible → outline → chapter | Nearly all implementation-backed projects, especially InkOS, Novel-OS, Novel Engine, and oh-story-claudecode | Provides stable handoffs and inspectable intermediate artifacts | Full-bible prompts grow; plain text state drifts | Keep, with typed SQLite records and bounded context |
| Premise/outline alternatives + approval | NovelGenerator, OpenWrite, AI_novel, Nigh, Novel Creator Skill, Maliang | Makes author intent explicit and keeps expensive planning reversible | Some systems approve only outline while later canon auto-writes | Extend choice flow to premise, characters, beats, prose, and canon proposals |
| Arc/volume expansion on demand | Nigh, SAGA, ainovel-cli, Novel Creator Skill, LibriScribe | Avoids one giant long-book call; supports serial pacing | More state transitions and outline-tail migration | Adopt layered outline only as a compact domain model, not a second orchestrator |
| Scene/beat-level draft then assembly | LibriScribe, SAGA, Long-Novel-GPT, Novel Creator Skill, AI_novel, KazKozDev, InkOS, Novel Engine | Bounds context and enables targeted retry | Assembly can lose facts; more calls increase cost | Use beats as a candidate unit; persist beat outputs and final draft separately |
| Draft → audit → one repair → accept | Vela, Explosive, LibriScribe, Nigh, NovelForge, ainovel-cli, AI_novel | Keeps review evidence and revisions visible | LLM scores are noisy; some “pass” on audit errors | Make deterministic L1 hard, LLM L2 advisory/evidence-based, cap repair |
| Post-write state extraction | Nigh, YILING0013, NovelForge, AI_novel, Explosive, ainovel-cli, InkOS, Tianming, Biran, NovelClaw | Reduces future prompt dependence on raw prose | Auto-applied facts can corrupt canon; malformed extraction may fail open | Always write extraction as a proposal with source/evidence and explicit commit |
| Structured fact delta / truth settlement | Tianming, InkOS, Dramatica-Flow, NovelForge, Novel-OS | Gives state changes explicit categories, provenance, and validation before publication | Canon schemas and file projections can drift; silent auto-repair hides loss | Use compact Zod canon proposals, preserve raw evidence, and commit transactionally |
| Frozen finalization / projection replay | AI-Novel-Writer, lingfeng/webnovel-writer, InkOS, Novel Engine | Separates accepted prose from retryable indexes/notes and allows exact replay | Outbox/event machinery can exceed a local app’s needs | Start with one SQLite finalization record plus projection status, not a distributed outbox |
| Worker/run artifacts and bounded controller | NovelClaw, novel-studio, ProseForge, Novel-OS | Makes long work inspectable, cancellable, and resumable | Queue/worker stacks add deployment and concurrency complexity | Keep `generation_runs` and per-stage checkpoints local before adding workers |
| Full-book batch/autopilot | Autonovel, Explosive, ainovel-cli, Novel Creator Skill, LibriScribe | Useful for long unattended runs when state is durable | Cost, recovery, and quality debt compound quickly | Defer until one-chapter loop and recovery are proven; keep sequential |
| Reference deconstruction/adaptation | HarnessNovel, Long-Novel-GPT import, Novel Creator Skill, oh-story-claudecode research skills | Produces useful high-level patterns and context cards | Copyright, prompt injection, and imitation risk | Require source metadata/consent; import abstractions, never untrusted raw text as canon |

## LLM providers, routing, and structured output

### Provider boundary

The corpus ranges from one direct vendor to mature provider facades:

- KazKozDev/NovelGenerator is Gemini-only in the active path; its stream helper is not wired into the chapter loop.
- Autonovel calls Anthropic HTTP directly and duplicates helpers across scripts.
- 91Writing, HarnessNovel, Nigh, and SAGA primarily assume OpenAI-compatible endpoints; this is simple but shifts provider quirks to a gateway.
- Vela has a small interface with Gemini plus OpenAI-compatible HTTP; its profile catalog is broader than its concrete adapters.
- YILING0013, AI_novel, NovelForge, AI-Novel-Writing-Assistant, and ainovel-cli show increasingly capable adapter/factory designs. AI-Novel-Writing-Assistant is the closest broad Node/TypeScript backend analogue. NovelForge is instead a strong conceptual analogue for schema-backed cards and approval, with a Python/FastAPI backend and Vue/Electron frontend. ainovel-cli has the clearest role-level model/failover semantics.
- InkOS has the broadest catalog in this wave (OpenAI, Anthropic, Google, DeepSeek, Chinese gateways, local endpoints, and more) behind one `createLLMClient`/pi-ai boundary, with stream timeouts, usage accounting, stub mode, and explicit retry classes. Tianming uses Semantic Kernel across Anthropic, Gemini, Azure OpenAI, and OpenAI-compatible endpoints, while Biran exposes OpenAI/Gemini through LangChain and rejects shared-but-unimplemented providers.
- AI-Novel-Writer freezes a per-run model execution **receipt** (model, endpoint fingerprint, capabilities, output limits). AuthorAgent routes roles through an AI router and records usage/cost. Novel Engine supports Claude Code NDJSON/tools, sandboxed Codex, Ollama loops, llama-server SSE, and generic HTTP. These are useful metadata and routing patterns, but provider breadth does not replace a stable small contract. A frozen receipt is a debug/replay snapshot, not multi-instance lease recovery.
- oh-story-claudecode and lingfeng/webnovel-writer deliberately delegate calls to a logged-in host agent. NovelClaw and Novel-OS use OpenAI-compatible/Codex-style configuration behind local workers or prompt agents. Their evidence is strong for workflow boundaries but cannot prove provider-level retries, tokens, or cancellation from the repository alone.
- LibriScribe has per-agent model routing and fallback chains, but provider behavior lives partly in external SDKs and its JSON contract is prompt/parser based.

The practical V2 shape is one `ModelProvider` interface with separate capabilities rather than one adapter per business stage:

```text
generateText(input, options) -> TextResult
generateStructured<T>(input, schema, options) -> StructuredResult<T>
streamText(input, options) -> AsyncIterable<StreamEvent>   // optional capability
listModels()                                                // optional discovery
```

Provider/model identity, request ID, latency, token usage, finish/error reason, and capability decisions should be recorded without logging manuscript contents by default. A role can select a model, but domain services should not know whether it is OpenAI-compatible, Anthropic, Gemini, a CLI, or Mock.

### Structured-output comparison

| Contract strategy | Examples | Strength | Failure mode | V2 choice |
|---|---|---|---|---|
| Native JSON schema plus runtime schema | NovelForge, AI-Novel-Writing-Assistant, ainovel-cli; Gemini schemas in NovelGenerator; Tianming fact/CHANGES gates | Strongest type/cardinality enforcement when provider honors it | Custom proxies may lie; capability drift; provider-specific parameters | Prefer native schema, then validate with Zod regardless |
| Schema fallback + repair prompt | AI-Novel-Writing-Assistant, ainovel-cli, some AI_novel/LibriScribe paths | Supports providers without native schema and exposes correction | Extra calls and malformed/partial data | One bounded repair, then visible failure; never silently coerce canon |
| JSON mode / tolerant extraction | Nigh, Vela, HarnessNovel, AI_novel, OpenWrite, Long-Novel-GPT | Easy to implement and often works for bounded objects | Root shape may parse while semantics are wrong; no required-field guarantees | Use only for non-authoritative text or as fallback behind Zod |
| Fenced Markdown/marker parsing | Long-Novel-GPT, NovelWriter, KazKoz specialist agents, InkOS writer/parser | Good for prose/chunk alignment and human-readable prompts | Delimiter drift, marker collisions, and repair heuristics | Keep for prose UX where useful; not for canonical state unless followed by schema validation |
| Free-form text state | YILING0013, Autonovel, parts of NovelWriter | Flexible and easy for model | State loss, accidental mutation, impossible migration | Reject for authoritative canon; use typed records and proposals |

Structured output is most valuable for plans, facts, audit issues, and state deltas—not for prose itself. Prose should remain text, but its draft/final/revision metadata should be structured.

## Context, canon, RAG, and foreshadowing

### Context compiler patterns

The best context designs are selective and layered:

- Vela orders world/canon, character state, timeline, summaries, plot lines, chapter goal, retrieval, style, and hard constraints.
- Explosive’s `GenerationContextAssembler` deliberately excludes full bible, full outline, all characters, raw RAG, and anti-copy corpus from writer prompts; it sends mission, obligations, hard facts, relevant entities, and recent tails.
- Nigh combines outline/future window, previous tail, summaries, relevant settings, active foreshadows, and narrative memory.
- ainovel-cli uses adaptive recent-summary/timeline windows, arc/volume summaries, style anchors, and restore packs after compaction.
- AI_novel’s `BriefAssembler` turns ledger state into active characters, obligations, debts, hooks, and world facts.
- LibriScribe selects scene-plan entities and injects bounded research, while SAGA retrieves scene-specific graph facts and summarizes oversized context.
- HarnessNovel keeps core style, memory, working state, and history as explicit file sections and bounds world-knowledge aggregation.
- InkOS uses a governed four-layer rule stack (hard facts → author intent → planning → current task), then selects temporal facts/summaries/hooks with deterministic lexical retrieval. Tianming’s layered prompt combines immutable fact snapshots, recalled history, required entities, blueprint goals, prior tails, and a mandatory CHANGES section.
- Dramatica-Flow’s truth bundle carries provenance for who knows what, causal links, emotional arcs, and thread status. oh-story-claudecode keeps a structured tracking state authoritative and gives agents only compact derived views, while Novel Engine compacts conversations into a token budget and adds author-edit diffs.
- NovelClaw’s named memory banks and Novel-OS’s state/story-bible snapshots show that editable working memory can be useful without becoming authoritative canon. AuthorAgent adds tiered memory, lessons/preferences, and project-scoped search, but the gateway’s breadth needs stricter V2 boundaries.

The common rule is more important than any one schema: compile a small packet whose sections have priorities and provenance. A raw full-project dump is not continuity; it is an unbounded prompt and an injection surface.

V2’s `ContextCompiler` already sections system/register, last-two **summaries**, active entity dossiers, the full termbase, and beats. The remaining corpus gaps are specific: it does not inject a previous prose tail or open plot threads; token estimates are `chars/4`; entity dossiers can include **secrets**; empty `active_canon_ids` falls back to the first five entities; there is no recorded truncation/source-ID list. Explosive’s assembler is the correction: mission, obligations, hard facts, relevant entities, recent tails — not full bible, not all characters, not raw RAG.

### Canon and state

There are four useful levels of canon maturity:

1. **Prompt-only state:** 91Writing, Autonovel, and parts of NovelWriter/YILING rely mainly on files inserted into prompts. Easy to edit, weakly enforceable.
2. **Structured files:** Nigh, ainovel-cli, Novel Creator Skill, HarnessNovel, and Long-Novel-GPT use JSON/Markdown records for characters, state, outline, memory, or foreshadowing. Inspectable and portable, but cross-file transactions are difficult.
3. **SQLite/card records:** Vela, OpenWrite, AI_novel, NovelForge, AI-Novel-Writing-Assistant, Novel-OS, AuthorAgent, and NovelClaw can query entities, relations, revisions, jobs, memory banks, or proposals. This supports the V2 domain model.
4. **Graph plus workflow checkpoint:** SAGA adds Neo4j and LangGraph SQLite checkpoints. Powerful for relationships, but substantially more operational surface than a local-first first slice needs.

V2 should begin at level 3 with simple SQLite tables and optional JSON/Markdown projections. A graph view can be derived later if relationship queries become a measured bottleneck.

### Retrieval and RAG reality check

“RAG” in the corpus means several different things:

- Lexical/file retrieval: Novel Creator Skill, LibriScribe, and Nigh’s deterministic memory formatting are explainable and local. HarnessNovel’s card selection and Long-Novel-GPT’s chunk windows are retrieval-like but not semantic vector search.
- Vector retrieval: Vela uses LanceDB; YILING0013 and AI_novel use Chroma; Explosive describes hybrid lexical/vector retrieval; SAGA uses graph-stored embeddings; Biran/ReNovel-AI uses persistent Chroma with local/OpenAI embeddings; NovelClaw and Novel-Claude make vectors optional. These implementations still need metadata, scope, embedding identity, stable replacement semantics, and failure visibility.
- Hybrid but non-vector retrieval: InkOS combines lexical chunks, chapter keyword indexes, category quotas, recency, and optional embeddings; AI-Novel-Writer’s advertised BM25 fallback is actually a weaker SQL `LIKE` search; AuthorAgent uses project-scoped memory search and FTS-style indexing. “RAG” should therefore name the retrieval algorithm and evidence IDs, not just the presence of a vector store.
- Prompt-selected context: Long-Novel-GPT and some planned modules ask the LLM to choose chunks, which is not independent retrieval evidence.
- Unwired or dormant RAG: NovelWriter’s Chroma helper is commented/dormant; some README claims across the corpus exceed active call paths.

Start V2 with deterministic SQLite queries over chapter summaries, entities, terms, and open threads. Add embeddings only behind a measured recall problem, with project/chapter/entity metadata, source labels, embedding model/version, and a visible “retrieval unavailable” status. Selected evidence should be shown to the author or recorded in the generation run.

### Foreshadowing and obligations

Foreshadowing is one of the clearest Chinese serial-fiction needs. Nigh has a first-class ledger with planted/progressing/resolved/abandoned states and overdue warnings; ainovel-cli persists active foreshadows and chapter fact updates; Novel Creator Skill tracks anchor windows, forbidden reveals, anti-resolution, and event cooldown; Explosive has payoff ledgers and protected secrets; AI_novel tracks debts and obligations; HarnessNovel carries arcs/mechanics and explicit state transitions. These patterns preserve reader promises better than a generic “remember previous chapters” instruction.

The V2 version should stay a small `plot_threads` table (already present). Align fields with the corpus ledgers: status (`open`/`progressing`/`resolved`/`dropped`), setup chapter, target range, evidence, optional author-selected priority. The model may propose updates, but acceptance should be explicit. Overdue warnings are deterministic; payoff quality remains an audit signal, not a truth score.

## Author control and choice-first behavior

| Control point | Strong examples | What the author can do | V2 adoption |
|---|---|---|---|
| Outline approval/regeneration/apply | NovelGenerator, Nigh, Maliang, AI_novel proposals | Review/select an outline; supported systems also regenerate or apply it before prose generation | Make premise, outline, and beat boards first-class choices |
| Candidate proposal/accept | AI_novel `propose_*`/`accept`, OpenWrite text blocks/promote, NovelForge memory preview/apply, Tianming CHANGES, InkOS governed intent | Compare or accept structured candidates and state deltas | Use durable candidate rows and explicit commit mutations |
| Prompt preview/edit | YILING0013, Long-Novel-GPT, HarnessNovel, NovelWriter | Inspect or alter the exact model instruction | Keep prompt preview for chapter/beat generation and log a redacted trace |
| Draft diff/revision | Vela revisions/diff tabs, Long-Novel-GPT chunk diffs, Nigh quote revision, OpenWrite insert/promote | Preserve base and select a revision/segment | Separate draft, revision, final; support segment and full-chapter paths |
| Canon preview/apply | NovelForge memory preview, AI_novel planning acceptance, Nigh conflict surfacing, InkOS observer/settler, Dramatica-Flow settlement, AI-Novel-Writer finalization | Review state changes before persistence | Mandatory for extracted facts, relations, terms, and foreshadow updates |
| Autopilot | Explosive, Autonovel, ainovel-cli, Novel Creator Skill | Run many chapters with bounded policies | Offer only after manual path works; pause on unresolved conflicts |

The best pattern is “candidate first, canonical commit second.” A human can still choose automation, but the system must preserve the boundary and make the choice reversible. Auto-confirm flags should be explicit and should never turn failed generation or fallback template text into canon.

## Persistence, recovery, and streaming comparison

### Persistence/recovery patterns

- **Strongest commit recovery:** ainovel-cli freezes a normalized commit payload and draft body, persists staged `PendingCommit` state, and replays the original payload after interruption. This is the best single pattern in the corpus for V2 to adapt to one SQLite transaction/checkpoint table. InkOS reaches a similar local outcome with atomic truth sets and an explicit `state-degraded`/`repair-state` path.
- **Strongest accepted-text boundary:** AI-Novel-Writer finalizes content and creates an immutable hash/revision outbox row in one SQLite transaction, then retries knowledge/notes/character-state projections independently. lingfeng/webnovel-writer writes accepted chapter commits/events first and replays per-writer projections by hash; Novel Engine versions all Markdown/JSON writes and marks interrupted streams on restart. These patterns separate canonical acceptance from derived work without requiring a distributed queue.
- **Strong checkpoint conflict detection:** SAGA keeps large artifacts outside LangGraph SQLite, stores checksummed content references, validates project/chapter/file alignment on resume, and fails loudly on divergence.
- **Durable workflow records:** Explosive persists task status, heartbeat, cancellation, retries, quality debt, and artifact sync checkpoints; NovelForge persists workflow runs, node execution state, idempotency keys, and zombie cleanup; NovelClaw stores `status.json`, worker/progress logs, output/chapter artifacts, cancellation, timeouts, and database/error fallbacks; Xiaoyangy/novel-studio persists per-stage receipts and filesystem run stores.
- **Practical file checkpoints:** Nigh saves progress at action boundaries and separates chapter files from lightweight progress metadata. Novel Creator Skill uses request/hash idempotency, snapshots, locks, and gate artifacts. HarnessNovel uses digests, raw backups, serialized workspace tasks, and restart-to-failed records.
- **Truth-bundle transactions:** oh-story-claudecode keeps one structured tracking authority, requires expected revisions and contiguous chapter deltas, renders derived views, and writes authority last with atomic replacement. Dramatica-Flow snapshots truth files but settles multiple files without a transaction; Tianming uses WAL/staging/backup to restore prior chapter truth where possible.
- **Fragile overwrites:** YILING0013, 91Writing, Long-Novel-GPT, Autonovel, and parts of NovelWriter overwrite text or state in place, often without transaction/version history. Their human-readable artifacts are useful, but interruption can leave chapters, summaries, indexes, and state out of sync.

For V2, a small SQLite `generation_runs`/`chapter_jobs` record should include status, request ID, stage, attempt, cancellation, input revision, checkpoint payload, output revision, and error. Use a transaction for the canonical mutation; keep large prose in chapter/revision tables or files as appropriate.

### Streaming and cancellation

Strong active token streaming exists in Nigh, Vela, 91Writing, Long-Novel-GPT, NovelForge, ainovel-cli, InkOS, Biran/ReNovel-AI, Novel-Claude, and Novel Engine. Explosive has LangChain/SSE chapter and repair streams. Vela, InkOS, and Novel Engine provide useful provider/stream recovery patterns; 91Writing’s stop button still does not abort the underlying fetch. KazKozDev declares a stream helper but the active path consumes complete strings. SAGA’s `astream()` is workflow progress, not token streaming; oh-story-claudecode and lingfeng delegate stream behavior to host CLIs; Novel Creator Skill, LibriScribe, Autonovel, HarnessNovel, AI_novel, Novel-OS, and YILING0013 are generally non-streaming. NovelClaw streams worker/progress artifacts rather than exposing a provider token stream.

V2 should expose SSE only after defining event semantics: `started`, `delta`, `progress`, `warning`, `failed`, `cancelled`, and `done`. Today `initSSE` emits `token`, `completed`, `draft_saved`, `error`, and `done`, and the stream route still **saves the draft** after the provider finishes — there is no abort path and no “partial candidate” status. Cancellation must reach the provider request, stop callbacks, and mark the run without accidentally committing partial text. Partial drafts can be saved as candidates, never silently finalized.

## Quality, audit, and revision

### Deterministic checks that recur

Across projects, cheap checks are valuable for:

- schema/required fields and cardinality;
- word/character count and paragraph/sentence bounds;
- forbidden terms, banned phrases, duplicate paragraphs, and repetition;
- chapter order, outline/beat presence, file freshness, and checkpoint integrity;
- dead-character/relationship/timeline violations;
- foreshadow setup/payoff windows and unresolved obligations;
- stale edit snapshots, source span preservation, and idempotent promotion/commit.

Novel Creator Skill, Nigh, LibriScribe, ainovel-cli, Vela, NovelForge, AI_novel, InkOS, oh-story-claudecode, and Dramatica-Flow combine these mechanical checks with explicit reports. InkOS adds post-write AI-tell, hook, repetition, and truth validation; oh-story-claudecode uses hard 90%/110% length and outline gates; Dramatica-Flow separates deterministic validators from an LLM audit. Their exact heuristics are not literary truth, but they are reproducible and useful as gates.

### LLM review and repair

Explosive, Vela, LibriScribe, Nigh, NovelForge, AI_novel, ainovel-cli, SAGA, NovelGenerator, InkOS, Biran/ReNovel-AI, Dramatica-Flow, and Novel Engine use model-based quality/review passes. The most reliable contract is evidence-bearing findings with severity, affected chapter/field, quoted evidence, and a repair suggestion. ainovel-cli’s `accept`/`polish`/`rewrite` review contract, InkOS’s score-improving bounded review cycle, and Explosive’s quality debt/issue governance are strong examples; NovelForge’s review-card draft then persistence boundary and AI-Novel-Writer’s explicit severity/evidence review are strong for author control. Biran and NovelClaw also illustrate why malformed review/evaluator JSON must fail visibly rather than default to “consistent” or a passing score.

Common weak implementations include a free-form review string, regex JSON extraction with silent default scores, “failed audit => passed” to avoid blocking, or a retry recommendation that never reaches the writer. NovelWriter, YILING0013, and KazKozDev demonstrate variants of this gap. V2 should never claim green when the reviewer failed to run or parse.

### Humanization and originality

Novel Creator Skill, HarnessNovel, NovelGenerator, Autonovel, and YILING0013 contain anti-cliché or “humanizer” passes. These can be useful style checks when they preserve facts, but detector percentages and lower AI-style signals are not proof of human authorship, originality, or copyright safety. Reference-novel ingestion needs license/consent metadata and an originality review independent of the writer model.

## Chinese versus English web-novel patterns

The corpus is not a controlled language experiment, but several patterns are consistent.

### Chinese-first patterns

- Dedicated Chinese prompt catalogs and a separate English catalog are common in Nigh and YILING0013; prompt switching is safer than trying to translate a single prompt late in the pipeline.
- Chinese serial systems emphasize chapter rhythm, cliffhangers, anti-resolution, event cooldowns, reader promises, cultivation/system mechanics, and foreshadow ledgers. Novel Creator Skill, HarnessNovel, Long-Novel-GPT, NovelForge, and Nigh make these explicit.
- Chinese-aware text handling matters: Long-Novel-GPT and YILING0013 split on Chinese punctuation; Nigh uses rune/paragraph limits; Novel Creator Skill uses Chinese/English tokens and file conventions. Generic whitespace token estimates are unreliable for Chinese budgets.
- “Termbase” and translated-register control are underdeveloped in most projects. The repeated lesson is to make locked terms and forbidden substitutions deterministic input and audit data, rather than relying on a style prompt.
- Reference workflows are more prominent in Chinese projects. They need source boundaries because “拆书/仿写” can easily become unlicensed copying or prompt injection.

### English or multilingual patterns

- English-oriented projects more often foreground scene plans, voice/style profiles, lore, factions, and prose quality dimensions than serialized term registers. LibriScribe, NovelWriter, Vela, Autonovel, AI-Novel-Writer, and Novel Engine are representative; Novel Engine additionally learns an author voice profile and separates reader/development/copy roles.
- Multilingual support is frequently asymmetric: YILING0013’s blueprint resume regex is Chinese-only despite an English parser; NovelWriter has hard-coded science-fiction wording and no language setting; provider catalogs are broader than prompt coverage. InkOS and Tianming are stronger multilingual references because their retrieval, prompt, and state layers explicitly handle Chinese/English or Chinese fact segmentation, but their parser/repair heuristics still need test coverage.
- English and Chinese workflows both need the same state primitives—entities, timeline, obligations, summaries, revisions—but should share schema while selecting locale-aware tokenization, prompts, parsers, and term audits.

### V2 implication

Language should be a project-level configuration that reaches prompt packs, chapter/beat parsing, token/character budgeting, terminology audits, and resume logic. Do not treat an English prompt toggle as complete multilingual support. Chinese-specific pacing and terminology should be optional policy data, not hidden global assumptions.

## Test, maturity, and evidence assessment

The corpus has no shared maturity score. A useful evidence ladder is:

1. **Source with little or no regression evidence:** KazKozDev/NovelGenerator, 91Writing, HarnessNovel, Autonovel, NovelWriter’s end-to-end path, Recurrent-LLM, NovelClaw, and parts of Novel Creator Skill. These can be valuable prototypes but should not be treated as proven full-book engines.
2. **Focused tests with material gaps:** Maliang has 10 Java test files/38 `@Test` annotations focused on prompt/context assembly, but Maven skips tests by default and the release was not built; YILING0013 reports 12 passing tests and `compileall`; OpenWrite reports 52 passing tests but 9 test files failing collection in its bare environment; Nigh has 18 Go test files/61 test functions but Go was unavailable; LibriScribe’s test collection stopped on eight missing-dependency errors; Vela has tests but no test script and no live run; Biran has 97 test functions but pytest collection failed; Dramatica-Flow has integration/server/LLM/thread tests but collection lacked `python-multipart`; Tianming has no conventional xUnit/NUnit/MSTest project.
3. **Broad source-level contract evidence, not live proof:** SAGA reports 101 Python test files and roughly 1,195 test definitions; ainovel-cli reports 114 Go test files and 729 test functions; Explosive lists many runtime/repair/recovery contracts; AI_novel has dedicated provider, storage, quality, and checkpoint tests; AI-Novel-Writer’s report documents Vitest/browser/release coverage of reliability contracts but does not record a reproduced pass count; AuthorAgent produced **396 passing tests in 19 suites** in this workspace, with **3 suites failing collection** on missing `multer`/`docx` (environmental, not an upstream claim); InkOS and Novel Engine have large test inventories but dependencies were absent; Xiaoyangy reports 317 Go test files but Go/vendor were unavailable; ProseForge is Docker-first with 266 Python test files and was not run; lingfeng reports roughly 83 test files/709 functions but missing test dependencies. The reports did not execute all suites, and no live provider or long-run benchmark was reproduced.

Evidence gaps repeat even in the strongest repositories: no fake provider running a complete outline→chapter→audit→commit loop, no crash injection at cross-artifact boundaries, no measured retrieval recall, no provider capability matrix, no Chinese/English parity fixture, no human-rated literary benchmark, and no reliable cost/quality curve across hundreds of chapters. V2’s acceptance should separate offline mock proof, local runtime proof, and optional live-provider smoke proof.

## Repeated failure modes and rejected patterns

### Repeated failure modes

1. **README/source/release drift.** Maliang demonstrates a different failure mode: its default branch is documentation-only while release tag `1.0.0` contains the complete source, so branch-only inspection produced a false negative. NovelGenerator’s “multi-threaded/autonomous” language exceeds its sequential active path; NovelWriter’s RAG/QA retry is dormant; Autonovel’s documented foundation does not persist files in the inspected code; 91Writing’s provider presets are not native provider adapters.
2. **Free-form or weakly parsed state.** Fenced blocks, regex JSON, markers, and `JSON.parse` without schema validation regularly accept incomplete or semantically wrong data.
3. **Silent canon mutation.** LLM-maintained summaries, character state, graph updates, or `StateWriteback` can become authoritative without an author proposal/commit boundary.
4. **Structured state without a visible boundary.** Tianming, InkOS, NovelForge, and NovelClaw show the value of fact snapshots, CHANGES, and memory extraction, but malformed or over-eager canonicalization can still overwrite truth. Every delta needs source evidence, validation, and an explicit commit result.
5. **Unbounded context.** Full corpus/outline/bible concatenation causes token growth, cost spikes, and injection exposure. Even graph/vector systems can dump too much context without a mission-specific packet.
6. **False success on failure.** Empty provider results, fallback prose, default quality scores, or “audit unavailable => pass” can produce a green-looking chapter that was not generated or checked. Biran’s fail-open consistency and NovelClaw’s evaluator default are concrete examples.
7. **Cross-file inconsistency.** Writing chapter text, summary, canon, indexes, and progress as independent files makes interruption recoverable only by manual inspection. Browser localStorage and direct file truncation are particularly fragile; Dramatica-Flow and Novel-Claude both expose partial-settlement/restart gaps.
8. **Streaming/cancellation mismatch.** An unused stream helper, progress stream mislabeled as token stream, UI stop flag that does not abort the request, or partial output with no commit semantics misleads authors and can continue billing.
9. **Provider/config drift.** Model catalogs, protocol profiles, prompt locales, and runtime adapters often disagree. Some adapters raise while others return empty strings, making retry behavior inconsistent. Host-agent packs add a different boundary: provider retries and token accounting are invisible to the repository.
10. **Projection and worker complexity.** Immutable finalization plus retryable projections (AI-Novel-Writer, lingfeng) and worker/run artifacts (NovelClaw, ProseForge, novel-studio) improve recovery, but queues, outboxes, and duplicate app surfaces can become a second product before the chapter loop is proven.
11. **Tests that stop at units.** Parser and helper tests do not prove a real provider, SSE path, browser flow, recovery after process death, or a full novel run.
12. **Security and provenance debt.** Browser keys, plaintext configs, full prompt logging, exposed credentials, broad IPC, generated executable Skills, missing licenses, and reference-text imitation appear across the corpus.

### Patterns explicitly rejected for V2’s first slices

- A distributed or hosted orchestration stack (RabbitMQ, distributed lock/lease recovery, side-effect jobs, multi-instance locks, event-sourced outboxes, or a director command bus).
- Neo4j or a general graph database as the initial canon source; use normalized SQLite entities/relations and derive views.
- A vector database, reranker, or embedding worker before deterministic context queries demonstrate a recall problem.
- A full agent-skill deployment matrix or host-CLI adapter pack before V2’s own provider contract and cancellation semantics are proven.
- Provider-specific code embedded in story/domain modules, or direct browser calls carrying API keys.
- A single “autonomous” prompt that receives the whole manuscript and returns a chapter.
- Automatic full-file overwrite of drafts, summaries, or canon without a revision/proposal record.
- Infinite retries, silent fallback prose, default green audits, or auto-acceptance of malformed structured data.
- A distributed outbox/projection/event system copied wholesale from AI-Novel-Writer or lingfeng when one SQLite finalization row and idempotent projection status suffice.
- Humanizer/detector percentages as a quality, authorship, or copyright guarantee.
- Git hard reset or destructive repository operations as application-level rollback.
- Calling a prompt file, external-agent handoff, or unused module “implemented” without runtime evidence.

## Ranked recommendations for WebnovelStudio V2

These recommendations assume V2’s stated stack and **existing** Phase 1–6 modules: Node.js/TypeScript, Express, `node:sqlite`, Zod, SQLite, SSE, and one unified `ModelProvider`, with radical simplicity and author choice as non-negotiable constraints. Prefer extending `src/core/*` and `src/db/schema.sql` over new orchestration layers. Copyleft reports (AGPL/GPL) are architecture evidence only; do not copy their source without legal review.

1. **Implement the visible staged chapter contract first.** Keep project/story bible → canon/terms → outline/beat → draft → deterministic audit → optional LLM review → revision candidate → author commit → canon-sync proposal. Add the smallest useful structured delta (facts, hooks, relationships, state changes) after acceptance; make every stage a focused function with a typed input/output and a persisted artifact.
2. **Strengthen `ModelProvider` without multiplying frameworks.** Capability flags already exist; add normalized usage, finish/error reasons, timeout, and cancellation on the existing `generateText` / `generateStructured` / `streamText` / `listModels` surface. Persist a frozen model/endpoint/capability **receipt** on each `generation_runs` row when configuration matters. Do not add distributed lease-recovery. Keep provider selection in adapters/config, not in story services. Mock must remain a first-class provider.
3. **Make structured output authoritative only after Zod validation.** Prefer native JSON schema where discovered; fall back to a compact schema prompt and one repair attempt. Use Tianming-style `CHANGES`/fact snapshots as a design cue, not a delimiter contract. Persist raw response/error diagnostics separately. Reject incomplete arrays, extra fields, invalid enums, and oversized values rather than coercing them into canon.
4. **Build one bounded context compiler.** Keep the existing packet shape, but give sections stable priority: system/style/term rules; current blueprint and beats; active entity dossiers **without secrets**; locked facts and **chapter-relevant** terms; open threads/payoffs; recent summaries; previous ending tail; optional scoped retrieval with source IDs; target length and tension goal. Use InkOS/oh-story-style precedence (hard facts → author intent → plan → task), and record included source IDs, truncation decisions, and locale-aware token/character estimates.
5. **Make choice-first persistence a domain invariant.** `generation_options` already stores candidates. Extend that to beat/prose alternatives and explicit `select`, `combine`, `edit`, and `commit` mutations. A generated fact, relationship, or thread update is a **persisted** proposal with evidence, confidence, and source chapter; `CanonSyncEngine.applyProposal` must not run except through that commit.
6. **Use cheap deterministic audits before expensive LLM review.** Check schema, terms, banned phrases, length, beat coverage, chapter order, known facts, and thread/status constraints. Ask the LLM reviewer for evidence-backed issues and a repair proposal. Cap automatic repair to one bounded attempt and surface unresolved findings.
7. **Add simple, durable recovery.** Use a `generation_runs`/`chapter_jobs` table with status, stage, request ID, attempt, cancellation, input revision, checkpoint, and error. Before multi-table canon updates, persist a frozen commit intent or use a SQLite transaction. Record accepted prose first, then retryable derived projections with a hash/status row; resume the original intent, never request a new model response to guess what was being committed.
8. **Define real SSE and cancellation semantics.** Map today’s `token` events to `delta`, add `started`/`progress`/`cancelled`, wire `AbortController` through Express/provider, save partial output only as a draft candidate, and ensure cancelled/failed runs cannot finalize. Preserve partial stream evidence and interrupted status like Novel Engine/InkOS. Keep full-response mode for providers without streaming.
9. **Use explicit model-role routing, not hidden agents.** Architect/planner, writer, and reviewer can have different default models and budgets, but each remains a normal provider call. Host-agent workflows can inform prompt role boundaries, but V2 must own provider retries, usage, and cancellation. Add role-level fallback only after classifying retryable provider errors and preserving structured-output requirements.
10. **Treat retrieval as optional evidence.** Start with indexed SQLite queries over facts, entities, terms, summaries, and chapters. Add embeddings later with metadata/versioning and observable selected evidence. Imported/reference content must be untrusted and source-labeled.
11. **Make Chinese/English parity testable.** Maintain locale-aware prompt catalogs and parsers; use Chinese-aware character/segment handling and English tokenization where appropriate; test outline parsing, resume, terminology, and audit behavior in both languages.
12. **Keep privacy-safe observability and licensing hygiene.** Record model/provider/latency/token metadata by default, redact manuscript/prompt content, and require explicit diagnostic logging. Treat generated executable Skills, imported references, host-agent permissions, and provider endpoint files as untrusted surfaces. Do not ship credentials, plaintext secrets, misleading model status, or code copied from copyleft projects without legal review.
13. **Prove the real local loop before broad UI.** Add a mock-provider integration test from project creation through chapter commit/export, malformed structured-output repair, partial SSE/cancel, stale revision conflict, crash/recovery, projection replay, and canon proposal approval. Run `npm test` and `npx tsc --noEmit`; only then add a separate live-provider smoke check.

## Phased, practical adoption plan

This overlays the current codebase. Do not re-implement tables or modules that already exist; each phase is a seam to close.

### Phase 0 — contracts and evidence

Freeze and test the contracts already implied by schema + types: project/story bible, entity/term, outline/beat, chapter/draft/revision, audit finding, canon proposal, provider result, and generation run. The Mock provider and `tests/integration/workflow.test.ts` exist; extend that fixture instead of adding a second pipeline. Treat every README or research feature as a hypothesis until a test or runtime check demonstrates it.

### Phase 1 — choice-first completeness

`generation_options` already covers several stages. Persist beat/prose candidates the same way, and keep `select` / `combine` / `edit` / `commit` as explicit mutations. Add locale-aware prompt templates. The context preview route already exists (`GET /chapters/:id/context`); show included source IDs and truncation, not only the concatenated prompt.

### Phase 2 — harden the one-chapter loop

Context compilation, beat/full draft, L1/L2 audit, revision, and draft persistence already run. Next: bounded context sections with precedence, fail-closed term audits, evidence-bearing L2, one repair attempt, and mock cases for malformed output, empty output, retry, cancellation, and replay.

### Phase 3 — durable proposals, runs, and cancellation

Keep `analyzeDraftForCanonUpdates` as a proposer. Persist proposal rows (facts, relations, terms, foreshadows) and require accept before `applyProposal`. Add `generation_runs` with frozen commit intent. Upgrade SSE from `token`/`completed`/`draft_saved` to the named contract and wire `AbortController` through the provider. Record model/usage metadata with redaction.

### Phase 4 — serial-fiction depth

`plot_threads` and termbase exist. Add evidence/setup/target windows, overdue L1 warnings, character state snapshots as **proposals**, Chinese register/character-count audits, and quote/segment revision. Export (Markdown/TXT/HTML) is already derived and should stay derived.

### Phase 5 — measured enrichment only

Instrument context misses and retrieval requests. If deterministic SQLite retrieval is insufficient, add an optional embedding index with model/version/source metadata. If long runs require it, add resumable background work around `generation_runs`. Only introduce additional workers, complex orchestration, or external services when a measured local workflow failure justifies them.

## Repo-by-repo concise findings

Each item links to the full local report for source paths and evidence details.

- [MaliangAINovalWriter](./Deng-m1--MaliangAINovalWriter/report.md): release tag `1.0.0` contains a large Apache-2.0 Flutter/Spring WebFlux implementation with streamed next-outline alternatives, golden-opening composition, focused content/prompt providers, many model adapters, Mongo canon/settings/history, optional Chroma RAG, SSE, and persisted task infrastructure. Its best choice-first contracts are highly relevant; overlapping RAG/provider paths, disabled/default-partial features, skipped tests, unsafe defaults, and hosted-platform complexity are major cautions.
- [NovelWriter](./EdwardAThomson--NovelWriter/report.md): Python/Tkinter staged lore→structure→scene→chapter workflow with a thin external provider facade, checkpoint JSON, and focused unit tests. GUI coupling, dormant RAG, stale path assumptions, and review/retry shells limit headless reliability.
- [AI-Novel-Writing-Assistant](./ExplosiveCoderflome--AI-Novel-Writing-Assistant/report.md): TypeScript/Express/Prisma/SQLite system with chapter streaming, structured Zod output/repair, hybrid retrieval, durable jobs, quality closure, repair, and issue governance. Excellent architectural evidence, but its multi-projection orchestration is far beyond V2’s first slice and AGPL applies.
- [LibriScribe](./guerra2fernando--libriscribe/report.md): Python CLI with specialist agents, per-agent routing/fallback, Pydantic knowledge base, narrative facts with evidence quotes, lexical retrieval, quality/pacing/rewrite passes, and inspectable files. Test collection and license verification are incomplete.
- [Vela](./heider-x--vela/report.md): Electron/React/SQLite/LanceDB command workflow with native streaming/cancel, hard constraints, draft/review/revision records, deterministic consistency gate, and resumable finalization steps. Provider capability drift, heuristic extraction, and GPL-3.0 are material caveats.
- [OpenWrite](./ilrein--openwrite/report.md): React/Tiptap story canvas plus manuscript editor. Graph expansion is bounded and promotion is explicit/idempotent; optimistic `baseUpdatedAt` prevents blind overwrites. It has no active LLM streaming, canon extraction, or audit/revision engine.
- [NovelGenerator](./KazKozDev--NovelGenerator/report.md): Gemini-only browser prototype with outline approval, specialist structure/character/scene agents, chapter diffs, many polish passes, and localStorage snapshots. Active generation is mostly sequential/non-streaming, secrets are bundled client-side, and no tests are present.
- [SAGA](./Lanerra--saga/report.md): Python/LangGraph/Neo4j/SQLite-checkpoint scene loop with strict entity/relationship validation, graph healing, resumable content references, and broad test inventory. Strong separation of canon/files/checkpoints; Neo4j and workflow complexity are excessive for V2’s first slice.
- [Novel Creator Skill](./leenbj--novel-creator-skill/report.md): Chinese file-based CLI operating system with Beat Sheets, lexical retrieval, story graph, pacing/event cooldowns, gate artifacts, snapshots, idempotency, and external review handoffs. Strong chapter policy; no streaming or typed provider contract, and some “implemented” steps are prompt/handoff conventions.
- [Long-Novel-GPT](./MaoXiaoYuZ--Long-Novel-GPT/report.md): Chinese Gradio/Flask system that maps source chunks to generated chunks, streams SSE, shows diffs, and requires acceptance. Useful editing model; active RAG claims are partial, persistence is fragile, tests are demos, and credentials were found in source.
- [show-me-the-story](./Nigh--show-me-the-story/report.md): Go/Svelte local app with Chinese/English prompt packs, outline/foreshadow approval, streamed chapter generation, summaries, objective fact-check, memory, quote revision, and file-backed progress. A strong simple reference; retry policy is unbounded for many transient errors and no live runtime test was run.
- [autonovel](./NousResearch--autonovel/report.md): Anthropic-scripted staged pipeline with world/characters/outline/canon, adversarial edits, reader panels, score-based revisions, and Git snapshots. The inspected foundation generators print instead of persisting expected files, making the documented pipeline incomplete and rollback destructive.
- [91Writing](./ponysb--91Writing/report.md): Vue browser editor with Chinese prompts, active OpenAI-compatible SSE parser, auto-save, and partial-result fallback. No backend/canon/RAG/revision model; keys and full prompts live in localStorage, and stop does not cancel the fetch.
- [NovelForge](./RhythmicWave--NovelForge/report.md): FastAPI/Vue/Electron card system with JSON Schema→Pydantic structured generation, instruction-flow fallback, provider capability probes, SQLite/optional Neo4j relations, preview/apply memory, review cards, SSE, and durable workflow runs. Strong contracts but large scope, plaintext API keys, and AGPL.
- [AI_novel](./tyxben--AI_novel/report.md): Python proposal facade and scene pipeline with explicit accept/regenerate planning, ledger obligations, mockable LLM client, SQLite/file state, optional Chroma, quality checks, A/B comparison, and checkpoints. Canon writeback still auto-applies extracted facts, and migration between old/new services is incomplete.
- [ainovel-cli](./voocel--ainovel-cli/report.md): Go TUI/headless engine with deterministic routing, Architect/Writer/Editor roles, native/fallback schemas, adaptive layered context, role failover, strict tool contracts, extensive tests, and a frozen pending-commit recovery saga. Best invariant reference; filesystem protocol and complexity remain heavier than V2 needs.
- [harnessNovel](./XTmingyue--harnessNovel/report.md): Chinese reference-deconstruction CLI/workbench with chapter fact cards, natural story segments, world knowledge sections, mechanics state, digest-backed resume, raw backups, and style repair. No vector retrieval, streaming, mock provider, or conventional tests; immediate writes are not choice-first.
- [AI_NovelGenerator](./YILING0013--AI_NovelGenerator/report.md): Chinese/English CustomTkinter pipeline with architecture, blueprint, draft, finalization, Chroma retrieval, task-specific models, editable prompts, and 12 passing utility tests. Canon is free-form text, chapter writes overwrite, review is unstructured, and English resume is asymmetric.
- [InkOS](./Narcooo--inkos/report.md): TypeScript/ESM local CLI/core with a broad provider boundary, governed hard-fact/author-intent/planning/task context, temporal SQLite memory index, lexical retrieval, writer→observer→settler passes, structured CHANGES, atomic truth sets, stream timeout/retry handling, and explicit `state-degraded` repair. AGPL-3.0-only and dependency-free in this clone; tests were not run.
- [oh-story-claudecode](./worldwonderer--oh-story-claudecode/report.md): MIT host-agent skill pack for Chinese serial fiction. It delegates LLM calls to Claude/OpenCode/Codex/etc., enforces outline-before-prose, real character counts, compact tracking state, serial commits, path-safe dashboard writes, and deterministic post-write gates. It has no in-repo provider/retry implementation; dependencies and live host behavior were not tested.
- [Tianming Novel AI Writer](./zy-zmc--tianming-novel-ai-writer/report.md): .NET 8/WPF/Semantic Kernel/ONNX system centered on immutable fact snapshots, 12 delta categories, chapter blueprints, layered prompts, hybrid long-distance recall, WAL/staging publication, canonicalization, and bounded auto-rewrite. The README claims MIT but the referenced root `LICENSE` is absent; no conventional test project was found.
- [AI-Novel-Writer](./EthanYoQ--AI-Novel-Writer/report.md): GPL-3.0 Electron/React workspace with SQLite/LanceDB, OpenAI-compatible/Gemini adapters, frozen model receipts, eight-attempt/token/deadline budgets, finish-reason handling, fail-closed draft persistence, immutable finalization outbox, retryable post-processing, and a bounded ReAct agent. The report documents in-repo Vitest/browser reliability coverage; that suite was not reproduced as a counted pass/fail here, and there is no live-provider proof. Do not confuse this with AuthorAgent’s 396-pass / 3-collection-failure result.
- [Recurrent-LLM](./jackaduma--Recurrent-LLM/report.md): MIT Gradio RecurrentGPT prototype that alternates human/model paragraph expansion, editable short-term summaries, cosine retrieval of two prior passages, and three continuation choices. It is valuable for recurrence UX but has cookie-only volatile state, regex labels, hard-coded legacy loaders, indefinite retries, no chapter/canon model, and no tests.
- [ReNovel-AI](./BiranSama--ReNovel-AI/report.md): GPL-3.0 Python/FastAPI rewrite workbench with OpenAI/Gemini LangChain gateway, SQLite domain state, Chroma RAG, character-state/event extraction, streaming rewrite, and consistency review. It demonstrates rich context decomposition but mutates memory/vectors before author save, has fail-open consistency, stale-vector duplication, interface drift, and an unexecutable test environment.
- [novel-studio](./Xiaoyangy--novel-studio/report.md): Apache-2.0 Go CLI engine with local LiteLLM replacement, Python dashboard, filesystem run stores, multi-agent plan/render/review/finalize stages, optional RAG readiness, and resumable receipts. Its stage contracts and run artifacts are useful; 1,226 tracked files/317 test files and unavailable Go/no vendor make live verification impossible here.
- [ProseForge](./remacheybn408-boop--ProseForge/report.md): AGPL-3.0 Python/FastAPI/React workspace spanning ordinary Work mode, V2 workflow graphs, V3 Agent Swarm, Story Bible promises/facts, RAG, review/rewrite proposals, usage, and exports. Docker-first PostgreSQL/Redis/Celery/BlobStore architecture is far larger than V2’s first slice; 266 test files were not run in the clone.
- [Dramatica-Flow](./ydsgangge-ux--dramatica-flow/report.md): Python/FastAPI pipeline with DeepSeek/Ollama-compatible providers and Pydantic agents for architect, writer, auditor, reviser, and summary. Its truth bundle tracks causal links, emotions, information provenance, threads, and hooks; deterministic validators precede LLM audit and two revision rounds. README MIT has no root license; pytest collection lacked `python-multipart`.
- [webnovel-writer](./lingfengQAQ--webnovel-writer/report.md): GPL-3.0 Claude Code skill system whose host model writes/reviews while Python scripts implement preflight, evidence-bearing review, anti-AI/term gates, chapter commits, event/projection ledgers, BM25/vector retrieval, backups, and replayable projections. Strong accepted-facts boundary, but provider semantics live outside the repo and the reported 83-file/709-function suite was not runnable.
- [Novel-OS](./mrigankad--Novel-OS/report.md): MIT Python/FastAPI/React/Vite local studio with Architect/Scribe/Editor/Continuity/Style prompts, project isolation, staged chapter artifacts, context packs, review JSON, canon proposals, snapshots, and recovery. Targeted pytest evidence is 40 passed; live providers and broader integration remain unverified.
- [AuthorAgent](./Ckokoski--AuthorAgent/report.md): MIT Node 22/TypeScript gateway with Express/Socket.IO, SQLite/FTS5, AI router, encrypted vault, memory tiers/search, research gate, personas, cost tracking, skills, revision, and project engines. It is a broad provider/agent platform with useful prompt and audit contracts; 396 tests passed but three suites failed collection in the shared environment, with no live-provider proof.
- [Novel-Claude](./wzxsph--Novel-Claude/report.md): GPL-3.0 code despite a README MIT badge; Python CLI/REPL stages world, volume, chapter, streamed prose, optional Chroma/Zhipu entity RAG, review, tracking, and Skills. Temp writes and chapter state are inspectable, but resume restarts, rewrite can still mark completion, entity tracking mutates blueprint directly, and generated Skills are not sandboxed.
- [NovelClaw](./iLearn-Lab--NovelClaw/report.md): MIT Python/FastAPI/SQLite workspace with named memory banks, optional retrieval, specialized writer/world/plot/character agents, bounded OpenClaw-style ReAct tools, per-job subprocesses, logs/progress/output/chapter artifacts, cancellation/timeouts, and human ask/reply files. It has no tracked automated test suite, duplicated `apps/novelclaw`/`apps/multiagent` surfaces, and fail-open evaluator/consistency defaults.
- [Novel Engine](./john-paul-ruf--novel-engine/report.md): AGPL-3.0 Electron/React/TypeScript publishing studio with editable agent prompts, Claude/Codex/Ollama/HTTP providers, voice profile and context manifests, bounded 150-iteration/four-hour auto-draft, blind-reader/development/revision/copy roles, SQLite WAL/version history, interrupted-stream recovery, and Pandoc export. Its provider breadth and file/agent canon are powerful but complex; roughly 179 test files were not run because dependencies were absent.

## Research limitations

- The sample was selected for relevance and discoverability, not random coverage. Projects with private code, different naming, or non-GitHub distribution are absent.
- Commits are historical snapshots from the local clones, not current upstream HEAD. Several clones are shallow or one-commit histories; repository health and maintenance cannot be inferred from them.
- No common model, prompt, corpus, language pair, or quality rubric was used. The synthesis compares architecture and evidence, not literary output.
- A source path, test name, or README claim does not prove a successful live provider call. Live credentials, local databases, vector services, browser bundles, and external SDKs were not standardized.
- Test counts are reported only where the corresponding report documented them. “No tests” means no relevant suite was found in the inspected checkout, not proof that upstream has none today.
- License status is a repository snapshot observation. Missing license files, badges, dependencies, generated prompts, reference data, and model/provider terms need separate legal review before reuse.
- Chinese/English observations are qualitative. Language support can differ by prompt, parser, tokenization, UI, and provider; a language label alone is not parity evidence.
- Retrieval quality, foreshadow payoff quality, humanization, and originality were not independently measured. A detector score or “RAG” label should not be treated as a validated outcome.
- Same-day V2 gap notes describe the checked-in tree on 2026-08-15. They are not a substitute for re-reading `schema.sql` after later commits.

The durable conclusion is therefore intentionally modest: borrow the corpus’s small, observable invariants—bounded context, typed proposals, author acceptance, deterministic routing/audits, and recoverable commits—and reimplement them inside V2’s existing Node/TypeScript/Express/SQLite contracts. Do not copy the corpus’s complexity or its unverified marketing claims.
