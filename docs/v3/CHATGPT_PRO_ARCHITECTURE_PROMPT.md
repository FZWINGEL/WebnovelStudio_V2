# Refine WebnovelStudio V3 into a concrete, maintainable desktop architecture

Act as a senior software architect experienced in Rust desktop applications, rich-text editors, local-first persistence, and author-assisted long-form writing systems. Evaluate the attached proposal critically and produce a stronger architecture that a small development team can implement.

The desired outcome is an authoring application that feels natural to use and protects the manuscript. Do not merely summarize the proposal, rubber-stamp its stack, or expand it into an enterprise platform. Resolve the important ambiguities, make defensible choices, and show how the difficult interactions actually work.

This is architecture and product design work. Do not start implementing the application. Small illustrative Rust/TypeScript types, SQL, and pseudocode are useful where they make a contract precise.

## 1. Context and the actual product problem

WebnovelStudio is a local-first application for developing and writing serialized novels, including progression fantasy, cultivation/xianxia, LitRPG, and other long-running fiction. It should support English and Chinese text without hard-coding one genre's structure as the universal writing process.

V2 uses Node.js/TypeScript, Express, SQLite, CLI/HTTP model providers, and a browser interface. It has acquired useful candidate/revision/history, context, audit, continuity, cancellation, and recovery behavior. Its UX still feels too close to the underlying code: fixed setup categories, technical statuses, developer terminology, and weak project creation/management.

The current V3 proposal recommends Tauri 2, a Rust core, React/TypeScript/Vite, Tiptap/ProseMirror, and SQLite. It also proposes a project library, freely ordered creative activities, a chapter editor with persistent chat, and feedback on selected text. It is a starting hypothesis, not a finished architecture.

Assume a single author working locally, primarily on Windows, across several projects. Assume a small development team and a strong preference for simple, inspectable code. Cross-platform delivery can follow qualification; real-time collaboration and cloud synchronization are not initial requirements.

## 2. Requirements that must survive your refinement

1. **Installed desktop application with a Rust core.** The author launches a normal application with its own window, native file operations, and ordinary desktop behavior. A website or a browser tab is not the requested product. Web technology inside the desktop window is acceptable.
2. **Excellent project management.** Creating, opening, finding, switching, resuming, renaming, duplicating, and archiving projects should be easy. A sample project must be an explicit choice. A first-time user must be able to create a blank project and write without connecting a model.
3. **Flexible creative order.** An author may start with worldbuilding, a protagonist, themes, hooks, a scene, pasted notes, or something else. They can move between these freely. No compulsory world bible, main character, outline, or fixed setup sequence before writing.
4. **Writing concepts in the interface.** Organize around projects, ideas, characters, story rules, scenes, chapters, and revision. Raw JSON, database paths, UUIDs, provider protocols, and internal pipeline statuses do not belong in ordinary writing flows.
5. **Whole-chapter feedback through conversation.** After a chapter is created, I want to GIVE feedback in a persistent chat: for example, “The second half feels rushed; make the confrontation more emotional but keep the ending.” The assistant should discuss and propose changes. This does not mean automatically running a paid AI critique after every chapter.
6. **Feedback on selected text.** I can select a word, sentence, paragraph, or multi-paragraph range and give feedback about that selection, through a small toolbar, a right-click menu, and a keyboard-accessible alternative. The quoted selection and editable scope remain visible in the conversation.
7. **Author control.** Discussion is not authorization to mutate the manuscript or establish canon. Suggested edits are inspectable, editable, applicable, rejectable, and undoable. Rewriting a selected sentence must not silently rewrite its surrounding paragraphs. Larger rewrites need an explicit scope and must preserve previous work.
8. **Reliable local work.** Autosave, restart, project switching, provider errors, interruption, and cancellation must not silently lose or overwrite acknowledged saves. Manual writing remains usable offline; AI availability depends on the selected provider.
9. **Visible model choice.** Keep recognizable active model names and separate controls for supported traits. Provider setup belongs in Settings. CLI-first integration and configured HTTP alternatives should remain possible without duplicating the writing engine.

Treat these product requirements as binding. Tauri versus another Rust-compatible desktop host, React versus another frontend, Tiptap versus another editor, database granularity, exact crate choices, navigation labels, and particular implementation mechanisms are open to challenge. Prefer the current candidates when they are adequate; change them only for a concrete benefit or identified blocker.

## 3. How to use the attachments and outside evidence

The supplied context consists of:

- `V3_RUST_REWRITE_PROPOSAL.md`: the architecture/product proposal to challenge and refine.
- `PRODUCT.md`: the confirmed user requirements. Its `Platform: web` metadata describes interface technology, not browser delivery; the desktop requirement above takes precedence.
- `NewResearch/Research1.txt`: research on LLM novel-writing systems, narrative memory, orchestration, persistence, and evaluation.
- `NewResearch/Research2.txt`: research on long-running webnovel craft and production.
- `NewResearch/webnovel_design_and_production_kit.md`: optional working templates, not mandatory workflow rules or validated numerical thresholds.
- `NewResearch/novel_writing_repository_audit_2026-09-05.json`: the source-inspection evidence ledger and its limits.
- `CURRENT_STATE_REVIEW.md`: historical V2 findings followed by their stabilization update. Use the update to distinguish repaired issues from original findings.
- Optional V2 screenshots and their evidence README: examples of the existing UX, not proposed V3 screens.

Inspect the files you can actually access and briefly disclose missing or unreadable context. Do not claim access to the local repository or to source files linked from documents unless they are supplied or you actually retrieve them. The snapshot's cited V2 tests are reported prior results, not tests you have run. If an archive cannot be read, identify the minimum individual files needed; still use the requirements in this prompt for independent progress.

Separate confirmed requirements, source-backed facts, research recommendations, your inferences, and unresolved assumptions. The repository ledger reports remote inspection without executed tests or generated-novel benchmarks. Narrative memory question-answering results do not establish full-novel quality. Do not turn suggested chapter counts, planning horizons, release rates, or reserve sizes into universal rules.

Use current official documentation and primary source code or papers to verify consequential, changeable technical claims: editor transaction behavior, Rust/JavaScript integration, WebView limitations, desktop testing, provider protocols, and dependency features. Cite exact sources near the claims, with version/commit/date when relevant. Distinguish open-source capabilities from paid extensions and hosted services. If browsing is unavailable, mark claims requiring verification and propose targeted experiments rather than inventing certainty.

Use the research selectively. Adding a graph database, embeddings, more agents, or a complex orchestration layer is not a benefit by itself. Explain the actual author problem a proposed capability solves and the smallest useful implementation.

## 4. Architecture questions to resolve

Prioritize the editor/persistence boundary, revision authority, and failure behavior. Do not give every low-risk library choice the same attention as manuscript correctness.

### A. Product structure and the smallest useful workflow

Refine the project library, project home, creative activities, manuscript editor, and assistant. Show how an author starts with a character in one project and directly with prose in another, then returns to unfinished work in both.

Decide whether notes, typed story cards, scenes, chapters, and outlines share a document model or need distinct types. Explain how optional templates provide useful structure without forcing authors to complete forms or maintain a second manuscript in a database. Account for relationships between story material and passages without requiring a graph UI.

Resolve the tension between free-order drafting and continuity checks. Specify precisely which operations are always allowed, which produce warnings, and which require a valid reviewed source. The current proposal delays assisted continuation when critical continuity remains unresolved but allows manual writing; evaluate whether that boundary is useful and minimal. If you change it, define an equally explicit authority model rather than an unspecified bypass.

### B. Desktop host, editor, and Rust/frontend ownership

Evaluate the proposed host/frontend/editor stack against the actual editing requirements. Compare only credible alternatives that could change the decision, then choose one coherent stack. Include native IME, Unicode selection, clipboard, accessibility, undo/redo, focus, resizing, rendering long chapters, packaging, and offline operation in the qualification criteria.

Choose the authoritative document representation and explain its versioned schema. Discuss stable block identity across split, merge, move, copy, paste, and import; formatting and scene breaks; and text/Markdown/export projections. Avoid a plain-text round trip that silently loses annotations or structure.

Resolve this explicitly: **ProseMirror/editor state lives in JavaScript, but persistence and domain authority live in Rust. What exactly crosses the boundary, and who validates and applies a change?** Do not assume Rust can execute ProseMirror transactions simply because their JSON can be deserialized. Compare a narrowly validated patch protocol, validated document snapshots, or another concrete mechanism and choose one.

Explain local responsiveness while Rust saves asynchronously. How are edits made after a save request preserved when its acknowledgment arrives? How does the frontend apply a Rust-confirmed revision without remounting the editor or overwriting newer local text? A SQLite transaction cannot atomically update an in-memory JavaScript editor: define acknowledgment, reconciliation, and crash behavior across that boundary.

### C. Selection anchors, comments, suggestions, and undo

Provide a concrete model for document version, selection anchor, discussion, message, proposed edit, and author decision. Clarify the difference between context the assistant may read and the text it may change.

Handle repeated quotations, formatted spans, cross-paragraph selections, emoji, combining characters, Chinese text, deleted targets, and moved paragraphs. State the offset coordinate convention and conversion/validation rules; UTF-16 offsets and UTF-8 byte offsets are not interchangeable. Explain what remains stable after restart when live editor mapping history may be unavailable.

Define whole-chapter feedback, passage feedback, and explicit whole-chapter rewrites through one understandable system. Explain whether a conversation follows a chapter, document revision, or particular passage, and how its historical target remains visible after edits.

Specify conflict behavior for multiple suggestions targeting the same range, “Apply all,” manual edits while generation runs, late results, and repeated Apply clicks. Prefer a conservative stale-result policy initially if safe rebasing would materially enlarge the implementation.

Explain undo/redo after applying AI changes, after a later manual edit, and after restart. Decide what must persist: durable revisions need not imply an indefinitely persisted editor undo stack. Also decide whether undo changes a suggestion's decision status or simply records another manuscript revision.

### D. Persistence, project lifecycle, and version authority

Evaluate one database per project versus one database for the library. Choose a project format and define what makes it portable, discoverable, duplicable, and recoverable. Clarify the role of the library registry, stable project identity, assets, preferences, credentials, and missing/moved folders.

Specify working-copy versions, immutable revisions, active pointers, ready/approved snapshots, and publication records without creating multiple competing sources of truth. Define a minimal entity/schema sketch with the important keys, references, uniqueness rules, and concurrency checks.

State transaction boundaries for save, apply suggestion, accept an author-defined story rule, finalize a chapter with extracted facts, invalidate later dependencies, and restore/import. If finalizing prose and narrative-state changes must be atomic, specify exactly what is staged, what becomes active, and how partially reviewed decisions are handled.

Handle project switching while jobs continue, app close, second windows/instances, SQLite thread ownership, disk-full/permission failures, backup consistency, interrupted restore, and schema upgrade failure. Keep single-writer enforcement proportionate to a local desktop app; do not introduce distributed coordination.

Define “Saved” honestly: which acknowledgment makes it true, and what can still be lost after a crash? Separate process-crash recovery from stronger power-loss guarantees. State backup/retention defaults as proposals and distinguish pruning caches from deleting manuscript history.

### E. Narrative truth, context, and revision consequences

Choose the smallest useful representation of ideas, author intentions, explicit world rules, established events, character beliefs/knowledge, reader disclosures, promises, and accepted summaries. Explain where flexible documents suffice and where typed relations are necessary.

Resolve provenance and temporal scope: world time, chapter/scene disclosure order, and manuscript revision are different coordinates. Explain how changes to an earlier chapter affect facts and readiness without deleting later prose. Treat dependency-based impact detection as incomplete unless evidence supports stronger coverage.

Design context assembly separately for brainstorming, outlining, drafting, overall chapter feedback, and passage revision. Include applicable story state, relevant previous prose, active promises, terminology, and the actual selected text. Choose sensible omission and truncation policies within provider limits, with an inspectable receipt.

Address leakage through chat history, summaries, retrieved notes, and source quotations. A relevance filter is not a knowledge boundary. Explain how an author can discuss a future secret or request foreshadowing without accidentally teaching a POV character the secret. Do not promise that prompt instructions alone can guarantee narrative correctness.

Start with exact references and local search if adequate. Define when embeddings would be justified by an evaluation failure. Specify freshness/version checks and rebuild behavior for projections, while keeping accepted narrative summaries distinct from disposable indexes.

### F. Provider adapters, jobs, and interruption

Define one small provider abstraction with explicit capabilities, model discovery/cache behavior, exact selected model/traits, streaming, structured responses where available, and cancellation. Preserve differences in provider capability rather than presenting unsupported settings as effective.

Describe persisted request identity, source document/context snapshots, progress, partial output, and terminal results. Distinguish stopping a stream, terminating upstream work, retrying the same input, continuing partial text, and resuming an actual provider session. Clarify which are supported initially.

Specify the cancellation/completion race, duplicated or out-of-order UI messages, renderer reload, project switch, and crash between durable completion and visible acknowledgment. Local idempotency must not be misrepresented as exactly-once execution or billing at an external provider. Avoid silent retries that may repeat paid work or produce an unintended alternative.

For CLI providers, cover argument construction, credentials, process-tree cleanup on Windows, output framing, and unsupported/missing installations. For HTTP providers, cover timeouts, broken streams, errors, and partial output. Use a deterministic mock and a minimal contract suite before broad provider coverage.

### G. Migration, exports, delivery, and operational boundaries

Refine a read-only V2 import into new V3 projects. Account for working text, previous drafts, approved pointers, notes, candidates, conversations if present, receipts, review decisions, and unresolved continuity. Distinguish actively migrated semantics from preserved legacy evidence. Do not assume all existing data is disposable demo content or require full legacy feature parity without explaining its value.

Define import validation, resumability or safe restart, duplicate detection, and handling of unsupported schema versions. Do not convert a live V2 database in place. Explain what evidence makes it safe to retire V2 for an actual manuscript.

Define ready-version export versus explicit working-draft export, treatment of omissions and pending suggestions, and the minimal export formats for the first slice. Keep publication state separate from editing and export.

Cover only the desktop operational controls that materially affect the architecture: command/file scopes, untrusted pasted/imported content, credentials outside the renderer and backups, local logs without unnecessary manuscript/secret exposure, and recoverable updates/migrations. Avoid expanding this into a generic security checklist or cloud infrastructure plan.

## 5. Concrete scenarios your design must walk through

Use specific IDs/versions and ordered actions where helpful. For each scenario show the author interaction, frontend state, Rust command, durable writes, response/event, and failure/conflict outcome. Refer to shared behavior instead of repeating boilerplate.

1. **Two different beginnings:** create project A from a protagonist idea and project B from a blank chapter; switch between them with pending autosaves; restart and resume the right text and discussion.
2. **Whole-chapter discussion:** draft chapter 7, give pacing feedback, discuss a proposed revision plan, inspect three edits, and apply only one. The other suggestions remain unaccepted.
3. **Precise edit during concurrent typing:** select a repeated sentence containing Chinese text or emoji, request a change, edit elsewhere, then edit the target before the response arrives. Demonstrate the conservative conflict policy and a successful retry against the current target.
4. **Apply acknowledgment lost:** Rust commits an accepted suggestion, then the renderer crashes before receiving the response. Restart and retry without applying it twice or losing subsequent recoverable work. Explain Undo after recovery.
5. **Earlier continuity change:** chapter 8 changes possession of a key, affecting chapter 12. Preserve later prose, show what is known versus uncertain, and explain which continuation/export actions remain valid.
6. **Stop/completion race and restore:** stop a provider just as it finishes; later attempt to restore a backup while another project job is running. Explain cancellation scope, project ownership, quiescence, and recovery without inventing a global distributed scheduler.

## 6. What I want you to deliver

Produce one coherent refined architecture, preferably as `V3_ARCHITECTURE_REFINED.md`, followed by a compact `V3_FIRST_SLICE_PLAN.md`. If file creation is unavailable, provide their contents in clearly separated Markdown sections.

The refined architecture should contain:

- A short verdict and the most consequential changes to the original proposal.
- A decision table: chosen approach, important alternative, rationale, tradeoff, evidence/assumption, and what would justify revisiting it.
- The author workflow and the minimal domain vocabulary, clearly separating UX labels from internal states.
- A component diagram, ownership boundaries, proposed small repository/module layout, and runtime/process model.
- A focused data model and representative Rust/TypeScript contracts for save, feedback request, proposed patch, application, cancellation, and reconciliation. Include important preconditions, transaction boundaries, errors, and idempotency behavior; avoid hundreds of lines of speculative scaffolding.
- The six scenario walkthroughs, using sequence diagrams where they make races easier to assess.
- Core invariants and a prioritized failure/test matrix tied to those invariants.
- Migration/export/recovery rules and native editor qualification criteria.
- An explicit “keep / change / simplify / defer” comparison with the original proposal, plus remaining assumptions.

The first-slice plan should identify the smallest end-to-end implementation that proves the desktop editing and feedback experience, a dependency-ordered set of reviewable work packages, the tests that define completion, and the experiments that might change the architecture. Separate mocked UX proof, persistence correctness, native WebView qualification, live-provider acceptance, and narrative-quality evaluation. Give estimates only if their assumptions are explicit; do not manufacture a delivery date.

Make decisions wherever evidence permits. For genuinely unresolved technical choices, recommend a default and a small decisive experiment. If a user decision is indispensable, ask at most three focused questions at the end after completing the independent analysis. Do not make a broad questionnaire a prerequisite for a useful result.

## 7. Standard for a good answer

The answer should be technically detailed enough that another engineer can implement the first slice without guessing the document authority, edit protocol, concurrency rules, or recovery behavior. It should still be small enough for a single authoring application maintained by a small team.

Every substantial subsystem should have an identifiable user need, owner, source of truth, and failure policy. Keep ordinary functions and transactions when they are sufficient. Explicit enums and a small job lifecycle are fine; an event-sourced workflow engine, outbox platform, multi-agent framework, CRDT system, or extensible plugin runtime needs a demonstrated requirement.

Preserve the desktop, Rust, flexible-project, and feedback requirements. Challenge implementation assumptions freely. Prefer a precise unresolved limitation over a vague guarantee, and a justified simplification over additional architecture. Return the refined design itself, not merely advice about how someone could refine it later.
