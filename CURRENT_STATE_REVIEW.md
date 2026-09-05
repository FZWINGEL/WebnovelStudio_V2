# WebnovelStudio V2 current-state review

**Review date:** 2026-09-05

**Scope:** current working tree, source and tests, plus a fresh browser run against an isolated in-memory database on port 4317. No user database was edited and no live LLM generation was run.

## Publication refresh — 2026-09-05

The publication pass revalidated V2 on Node.js 24.20.0 after a clean `npm ci`: 169 unit/integration tests, five browser tests, TypeScript, build, and a compiled-server smoke covering six pages and 28 referenced assets all passed. The smoke starts from a temporary working directory and isolated database. `npm audit` reports zero vulnerabilities after pinning the patched `qs` 6.16.0 transitive dependency.

The repository now includes Windows/Ubuntu GitHub Actions checks, a pinned Node runtime, corrected validation commands, and dated historical status notes in the original specification artifacts. Temporary visual captures, local databases/caches, and the generated V3 handoff archive remain ignored; durable V3 research/proposal documents are explicitly planning material. GitHub Actions supplies the remote validation record after publication; these local results do not establish live-provider or long-manuscript acceptance.

The first GitHub run passed on Ubuntu and exposed a delayed-refresh race on Windows: a plan-generation response could replace a newer hand edit with an older snapshot. Both editor implementations now retain locally edited plans across refreshes. The browser regression explicitly holds a stale response until after an edit, checks the editor buffer, then waits for the commit response and verifies both the saved plan and authoritative revision. This regression failed before the fix and passed afterward.

## Stabilization update — 2026-09-05

The findings below record the original, pre-fix review. Their line references describe that snapshot. The subsequent repair keeps the existing stack and preserves the in-progress working tree.

| Finding | Implemented repair | Regression evidence |
| --- | --- | --- |
| Prose lost on pane toggle | Editor buffers survive renders; autosaves serialize captured values; dependent actions flush edits | `desk-autosave.test.ts`, `tests/browser/studio.spec.ts` |
| Unsafe database restore | Validate SQLite integrity, references, schema and migrations in a staged file; create a recovery snapshot; reopen the same connection; recover after installation failure; wait for generation to unwind | `restore-safety.test.ts`, `local-backup.test.ts` |
| Static settlement presented as analysis | Selected provider receives approved prose; exact messages/options and receipt persist before await; exact quotes and source binding validate proposals; failures and cancellation discard results | `settlement-safety.test.ts`, `workflow.test.ts` |
| Continue bypasses settlement/dirty history | Require approved complete source and matching actual summary; enforce target boundary; preserve earliest dirty chapter; expose reconciliation and stale-proposal dismissal | `settlement-safety.test.ts`, `workflow.test.ts`, browser workflow |
| Stop uses stale run IDs | Desk allocates run IDs before requesting work; Stop targets the active ID; terminal cancellation cannot rewrite history; cancelled output remains partial | `generation-recovery.test.ts`, browser first/second Stop regression |
| Resume uses fresh context | Reuse recorded provider, options, receipt, generation mode, and beat snapshot in a linked replacement run | `generation-recovery.test.ts` |
| HTTP stream failure loses emitted text | Accumulate stream output and attach it to typed provider failures across all four HTTP adapters | `http-stream-recovery.test.ts`, `generation-recovery.test.ts` |
| Selected plan loses metadata | Commit the matching editable working plan with full title, summary, canon, hook, beats, and source option provenance | Persisted browser plan regression |
| Planning drops model/traits | Forward selection through all seven planning routes; persist exact requests and candidate source run IDs | `planning-generation.test.ts`, `generation-provider.test.ts` |
| Incomplete non-draft lifecycle | Durable planning, settlement, L2 and repair runs; real per-beat drafting; tracked segment replacement | `audit-recovery.test.ts`, `generation-recovery.test.ts` |
| Authority/history can split on failure | SQLite transactions and nested savepoints cover option status, projections, revisions, and active pointers | `commit-atomicity.test.ts`, `settlement-safety.test.ts` |
| Build/start and stale documentation | Correct compiled entry point, copy CSS/schema, resolve compiled browser imports, refresh README and AGENTS status prose | Build/start and six-page compiled browser smoke |

Validation uses mock providers, synthetic interrupted HTTP streams, isolated SQLite databases, and injected persistence failures. Live-provider acceptance and long-manuscript quality are not established by these checks. The context compiler still omits prior prose and does not inject pinned thread text into prompts; those pre-existing target gaps were outside the reported repair list.

### Verification after repairs

- `npm test`: **169 passed in 34 files**.
- `npm run test:browser`: **5 passed**, including prose persistence after reload, failed-save commit blocking, full plan metadata and hand edits, first/second Stop targets, and the real mock workflow through manual summary and Continue.
- `npx tsc --noEmit`: passed.
- `npm run build`: passed; `npm start` starts the compiled server successfully.
- Compiled browser smoke: Studio, Chapter Desk, Story Setup, Review Ledger, Reader, and Model Picker mount with no page errors or failed asset requests. The compiled server also initializes SQLite from outside the repository working directory.
- `git diff --check`: passed. Existing in-progress work was retained; no user database was modified.

## Original verdict (before repairs)

WebnovelStudio V2 is a substantial working prototype. The repository contains the planned broad surface: SQLite persistence, eight migrations, candidate and revision services, audits, context receipts, settlement, Studio/Setup/Desk/Ledger/Reader screens, and a deterministic 20-chapter fixture. The core test and type/build checks are green, but manuscript safety and generation lifecycle semantics still have correctness gaps. It is not ready for a real manuscript or unattended author workflow.

The documentation gives conflicting status signals. All 160 task checkboxes are checked, but several corresponding behaviors remain incomplete. README and AGENTS status prose describe the older backend and picker playground, understating the current implementation. Their engineering rules still apply.

## Verified baseline

- `126` tests pass in `25` files.
- `npx tsc --noEmit` passes.
- `npm run build` passes.
- `npm start` fails with `MODULE_NOT_FOUND`: [package.json](package.json#L10) points to `dist/index.js`, while TypeScript emits `dist/src/index.js`.
- Starting manually with `node dist/src/index.js` works against an in-memory database, but the built server returns 404 for `GET /ui-assets/studio/studioShell.css`, `GET /ui-assets/chapterDesk/ChapterDesk.css`, and `GET /model-picker-assets/ModelPicker.css`; `/` and `studioShell.js` return 200. The build therefore also needs to package CSS/assets.
- The browser review used the source development server and a fresh isolated in-memory database. It did not exercise live provider credentials.
- Git was already heavily in progress: `55` tracked files were modified and `148` files were untracked, including tooling and specification material. This review does not classify that work as complete or clean it up.

## Findings

### P1 — Chapter Desk autosave can overwrite prose with an empty value

The autosave path in [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L198)–[ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L215) schedules a debounced save, while render/toggle handling at [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L309), [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L416), and [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L477)–[ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L493) replaces the editor DOM. In the browser repro, typing prose and toggling the evidence panel before the roughly 700 ms debounce fired caused the stale render to empty the textarea. The pending save then read the new DOM, persisted an empty working prose value, and displayed `Saved`. Even after a successful save, toggling the panel can hide the edit because the snapshot is not updated.

Impact: an ordinary Desk interaction can silently discard manuscript text. Remedy: make the editor state authoritative across renders, cancel or supersede stale debounced writes, and update the snapshot after every successful save. Add a browser regression that types, toggles, waits, reloads, and verifies the prose.

### P1 — Restore accepts arbitrary bytes and can damage the active database

[studio.routes.ts](src/server/routes/studio.routes.ts#L58)–[studio.routes.ts](src/server/routes/studio.routes.ts#L73) accepts a nonempty raw body and [local-backup.ts](src/core/studio/local-backup.ts#L4)–[local-backup.ts](src/core/studio/local-backup.ts#L9) copies it over the configured database. There is no SQLite validation, pre-restore backup, or connection lifecycle handling. In an isolated HTTP repro, uploading `not sqlite` returned HTTP 200; the active and reopened database then failed. This is P1 because the repro requires a bad restore file, but the resulting failure is destructive.

Remedy: validate the backup as a readable SQLite database before replacement, create a recoverable backup, close/reopen the database through an explicit lifecycle, and return failure without changing the active file when validation fails. Add invalid-file and reopen tests.

### P1 — Settlement analysis is completed without provider-backed analysis

[settlement.analyzer.ts](src/core/sync/settlement.analyzer.ts#L11)–[settlement.analyzer.ts](src/core/sync/settlement.analyzer.ts#L70) receives a provider but does not use it. It creates completed static proposals: the summary comes from `chapter.summary` and the planned hook, every thread is echoed as deferrable, and the first canon item is echoed when present. A provider that throws still produces a completed result.

Impact: the UI can present settlement as an analysis result when no analysis occurred, and the proposals do not establish what actually happened in the draft. Remedy: either implement a traceable provider request with failure propagation and a frozen input, or explicitly label this as deterministic scaffolding and keep it out of an author-facing completion path. Tests should cover provider invocation and failure.

### P1 — Continuation can bypass settlement and dirty-history safeguards

[settlement.service.ts](src/core/sync/settlement.service.ts#L79)–[settlement.service.ts](src/core/sync/settlement.service.ts#L99) accepts a manually supplied summary without requiring an approved draft or binding the summary to a source draft. Its dirty check compares the current chapter number rather than the target continuation. The isolated repro created a chapter with no draft, supplied a manual summary, set `dirty_from=2`, and continued chapter 1 to chapter 2 successfully. [continuation.service.ts](src/core/story/continuation.service.ts#L26)–[continuation.service.ts](src/core/story/continuation.service.ts#L31) can also overwrite a lower dirty bound, and there is no public reconcile path that clears it.

Remedy: require settlement bound to an approved draft for continuation, check the target chapter against the dirty boundary, preserve the minimum dirty boundary, and provide a tested reconciliation action for the author.

### P1 — Desk Stop targets no run on the first run and can cancel old history later

The vanilla Desk starts `/chapters/:id/desk/write` and only refreshes `latestRun` after the request completes ([ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L514)–[ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L543)). The first Stop therefore has no run ID; later Stops use the previous completed run. The route in [chapter.routes.ts](src/server/routes/chapter.routes.ts#L71)–[chapter.routes.ts](src/server/routes/chapter.routes.ts#L93) creates the run ID before generation but returns it only after completion, so the client has no start handshake. The React twin has the same stale-ID shape. Finally, [draft.repo.ts](src/db/repositories/draft.repo.ts#L230)–[draft.repo.ts](src/db/repositories/draft.repo.ts#L232) allows `requestCancel` to update any uncancelled row, including a completed run; a bounded repro changed completed history to `cancelled`.

Remedy: allocate and return a run ID before generation, store it in client state immediately, make Stop target only queued/running states, and reject late cancellation of terminal history. Add first-run, second-run, and completed-run cancellation regressions for both UI implementations.

### P1 — Resume does not reuse the frozen context receipt

[chapter.drafter.ts](src/core/draft/chapter.drafter.ts#L41)–[chapter.drafter.ts](src/core/draft/chapter.drafter.ts#L67) compiles and freezes a new receipt before checking for an existing/resumed run, then sends the freshly compiled messages. [resume.service.ts](src/core/draft/resume.service.ts#L18)–[resume.service.ts](src/core/draft/resume.service.ts#L28) copies the original receipt ID and request metadata into the replacement run. In the bounded repro, the original run retained its old receipt, but after changing the chapter title the provider saw the new title; a second receipt was also created. The stored `frozen_request` contains only `chapterId` and `model`, so provider options and selection are not replayable.

Remedy: resolve an existing/resumed run before compilation, load and reuse its receipt and frozen request, and persist all inputs needed for deterministic replay. Add a mutation-after-interruption test that asserts the provider receives the original frozen context and no extra receipt is created.

### P1 — HTTP-style stream failures lose prose already emitted

[chapter.drafter.ts](src/core/draft/chapter.drafter.ts#L81)–[chapter.drafter.ts](src/core/draft/chapter.drafter.ts#L104) recovers partial output only when the error is a typed `ProviderError` carrying `failure.stdout`. The HTTP adapters rethrow plain errors after streaming, so emitted text is unavailable to the drafter. A bounded HTTP-style fake stream emitted text and then threw; the persisted failed candidate contained only `"(partial)"` and `is_partial=true`.

Remedy: make stream accumulation part of the shared provider contract or attach accumulated text to every adapter error, then persist the emitted prefix for failed and cancelled runs. Add adapter fixtures that emit text before a plain error.

### P2 — Selected plan metadata is lost when writing a chapter

The Desk path at [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L167)–[ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L176), [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L494)–[ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L507), and [ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L532)–[ChapterDesk.ts](src/ui/chapterDesk/ChapterDesk.ts#L533) copies beat and thread IDs but does not carry the selected option ID into the write/commit request. In the browser repro, a generated mock candidate with title, protagonist, and hook was clicked and committed; the resulting chapter still had title `Chapter 1`, summary `(uncommitted)`, no active canon IDs, and no hook.

Remedy: persist the selected option identity and map its payload into the chapter plan before generation. Add a commit-to-write browser test that checks title, summary, hook, and canon references.

## Secondary implementation gaps

The Story Setup generation routes resolve a provider but drop selected model/traits in several paths: [project.routes.ts](src/server/routes/project.routes.ts#L113), [canon.routes.ts](src/server/routes/canon.routes.ts#L60), [outline.routes.ts](src/server/routes/outline.routes.ts#L41), and [plot.routes.ts](src/server/routes/plot.routes.ts#L16). Only draft generation currently creates durable `generation_runs`; segmented drafting is an alias of full drafting and segment replacement lacks a complete run/receipt lifecycle. There is no real browser regression suite; the 20-chapter fixture directly constructs service flows and does not prove the end-to-end UI contract.

The browser happy path does work with the mock provider: Generate beat candidates → select → Commit plan → Write draft produced a completed, nonpartial 2,676-character draft. That does not remove the metadata-loss and lifecycle findings above. A source review also found a persistence-integrity risk that was not fault-injected: [authoritative-commit.service.ts](src/core/commit/authoritative-commit.service.ts#L9)–[authoritative-commit.service.ts](src/core/commit/authoritative-commit.service.ts#L30) marks options committed before dispatch, while `editCanon`, `editTerm`, and `editThread` update projections, append revisions, and move pointers without one SQL transaction ([authoritative-commit.service.ts](src/core/commit/authoritative-commit.service.ts#L69)–[authoritative-commit.service.ts](src/core/commit/authoritative-commit.service.ts#L102)). A partial failure could split authority from history; this needs an injected-failure test before severity is raised.

## Recommended stabilization order

1. Protect data first: autosave state ownership and validated restore.
2. Enforce true settlement and continuation gates, including dirty-history reconciliation.
3. Repair Stop, resume receipt replay, terminal run state, and partial stream recovery.
4. Preserve model/traits and selected plan metadata through the choice-to-generation flow.
5. Fix the production build/start path, package CSS/assets, and reconcile README/AGENTS status prose.
6. Add focused browser regressions and limited provider-adapter fixtures around each repaired contract.
