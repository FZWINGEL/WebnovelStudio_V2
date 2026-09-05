# WebnovelStudio V3: Rust desktop rewrite proposal

**Date:** 2026-09-05 · **Status:** proposal for review, not an implementation specification or shipped capability.

Build V3 as an **installed Tauri desktop application with a Rust core and a React/TypeScript editor using Tiptap/ProseMirror**. The product should open to the author's project library, support creative work in any order, and make conversation and precise text feedback part of the chapter editor.

The central change is the authoring experience. Rust provides a suitable home for persistence, context assembly, provider processes, and reliable file operations; it does not by itself improve story quality or usability. Preserve V2's hard-won manuscript safety while replacing its technical navigation and fixed setup presentation.

The first deliverable should prove one complete experience: **create two projects → develop either freely → write a chapter → discuss it → revise selected text → switch projects → restart safely → export**. Porting every existing subsystem comes after that experience works well.

## 1. Requirements this proposal treats as settled

- This is a desktop app with its own window, native file dialogs, menus, and installation. The author does not start a server or open a browser tab.
- The core is Rust. UI technology is delegated to the proposal, with editing quality taking priority.
- Managing and creating multiple projects must be easy.
- Authors can begin with worldbuilding, a main character, themes, hooks, a scene, or another idea. These are neither mandatory stages nor an exhaustive list.
- The interface should use writing concepts and ordinary language, with technical information available when useful.
- A chapter has a persistent conversation for overall feedback. Words, sentences, paragraphs, and larger selections also support feedback, including a context-menu entry.
- Generated suggestions require author acceptance. Local storage, recoverability, and simple engineering remain core principles.

These requirements are recorded in [PRODUCT.md](PRODUCT.md). The explicit Rust/desktop request changes the proposed V3 direction; it does not silently replace the engineering rules or workflow contracts governing existing V2 code.

## 2. What the current app teaches us

V2 now has substantial correctness work behind its candidate, revision, cancellation, and continuity boundaries. The [repair record](CURRENT_STATE_REVIEW.md#stabilization-update--2026-09-05) reports 169 unit/integration tests, five browser tests, and successful type/build checks. Those were validation of V2 behavior with mocks and controlled failures, not proof of usability, live-provider reliability, or novel quality.

For this proposal, I inspected current source and three screens at 1366 × 900 using an isolated mock database. The screenshots are evidence of the current interface, not V3 mockups or a user study: [Studio](docs/v3/evidence/v2-studio.png), [Story Setup](docs/v3/evidence/v2-story-setup.png), [Chapter Desk](docs/v3/evidence/v2-chapter-desk.png).

| Current observation | Consequence for V3 |
| --- | --- |
| A project creation API exists, but the shell offers a dropdown rather than a creation/library flow. Bootstrap seeds a demo. | Make Library, New Project, Open, and Import the actual entry experience. Samples should be an explicit choice. |
| Story Setup renders six fixed categories as a long collection of option boards, showing fields such as `core_conflict`. | Work on one creative intention at a time; show readable documents and optional prompts rather than database-shaped forms. |
| The empty Desk exposes generation, plan, draft, audit, settlement, and continuity statuses at once. | Show the manuscript first, then the next useful action and specific issues that matter now. |
| Prose is edited in a textarea; repair exists, but there is no persistent chapter chat or selection-feedback UI. | Make rich editing, anchored discussions, and reviewable edits a foundational slice. |
| Context evidence and history exist, but terms such as L2, settlement, UUIDs, and payload JSON reach the author. | Keep traceability underneath a plain-language explanation of what needs attention. |

Source anchors: [project routes](src/server/routes/project.routes.ts), [Studio bootstrap](src/server/routes/studio.routes.ts), [shell](src/ui/studio/studioShell.ts), [Story Setup](src/ui/storySetup/StorySetup.ts), [Chapter Desk](src/ui/chapterDesk/ChapterDesk.ts), [revision route](src/server/routes/draft.routes.ts), [Review Ledger](src/ui/reviewLedger/ReviewLedger.ts). Relevant source locations are project.routes.ts:26–44, studio.routes.ts:16–29, StorySetup.ts:15–22 and 87–152, ChapterDesk.ts:392–417 and 459–514, and draft.routes.ts:259–278.

This is primarily a workflow redesign. Changing colors or putting the existing screens inside Tauri would leave the main problems intact.

## 3. What to take from the new research

I used all four files in `NewResearch/`. **R1** below means [Research1.txt](NewResearch/Research1.txt), **R2** means [Research2.txt](NewResearch/Research2.txt), and **Kit** means the [design and production kit](NewResearch/webnovel_design_and_production_kit.md). The [repository evidence ledger](NewResearch/novel_writing_repository_audit_2026-09-05.json) covers ten primary repositories through remote source/document inspection; it explicitly reports no installations, executed tests, generated novels, or quality benchmark.

| Research finding or recommendation | Proposed product behavior | Boundary |
| --- | --- | --- |
| Accepted prose, proposed changes, plans, and story state must remain distinct. R1:774–856. | AI work appears as suggestions. Applying an edit changes the working manuscript; approving story facts and marking a chapter ready are separate decisions. | A chat response is never automatically canon. |
| World truth, character belief, reader knowledge, and author plans differ. R1:411–437, 858–869. | Story notes can distinguish established facts, private intentions, and who knows what at a given chapter. | Begin with a few explicit fields and evidence links, not a graph database or complete simulation. |
| Context needs exact state, temporal and POV filtering, obligations, and deliberate packing. R1:941–980. | Show a concise “Used from your story” list and allow authors to include relevant notes. Preserve the exact context behind each request. | Retrieval relevance does not establish truth or permission to reveal a secret. |
| Rolling planning is more adaptable than fixing an entire long novel in detail. R1:441–467; R2:580–594. | Keep an arc direction and develop a movable horizon of upcoming chapters. | The research suggests different horizons; make this adjustable rather than declaring two or ten chapters universally correct. |
| Reader promises need meaningful payoffs and lasting consequences. R2:179–191, 631–710. | Optional promise, mystery, relationship, and progression notes connect setup to payoff and consequence. | No compulsory cliffhanger, numeric excitement score, or power-level increase per chapter. |
| Worldbuilding matters when rules constrain choices. R2:334–415. | Ask “What does this rule cost or prevent?” and link it to a character or scene. | A complete encyclopedia is never required before writing. |
| Revision changes can affect later facts, plans, and scenes. R1:628–646, 1021–1035. | Offer an impact review with linked passages and proposed repairs after a meaningful earlier edit. | Coverage is limited by recorded evidence and model judgment; never promise exhaustive detection or automatically rewrite later chapters. |
| Serialized and binge reading expose different pacing problems. R2:59–79; Kit:190–249. | Provide chapter reading and continuous reading, then optional release planning and categorized reader feedback. | Production schedules and reserve sizes in the Kit are suggested templates, not quality gates. |

Two source patterns were independently spot-checked: Novel-OS keeps unaccepted insertions out of the manuscript projection, and ainovel-cli uses explicit facts in a deterministic routing function. These support separating suggestions from accepted content and keeping orchestration ordinary and testable. They do not establish that either product produces better novels. [Novel-OS rich-text source](https://github.com/mrigankad/Novel-OS/blob/1bd4b5725a8225462873571eb9f9d26f5496ae83/api/richtext.py), [ainovel-cli router](https://github.com/voocel/ainovel-cli/blob/47df100f25ab7e6460db526cacb38329b6c36549/internal/flow/router.go).

Narrative World Model is relevant to temporal state and character knowledge, but its reported evaluation concerns narrative memory question answering. It is not evidence that adding its architecture improves a generated 100,000-word novel. The appropriate V3 response is a small, measurable memory design. [Narrative World Model paper](https://arxiv.org/abs/2607.05577).

The following interaction design and implementation choices are my synthesis, informed by the research and your requirements. Their usefulness still needs author trials.

## 4. The proposed everyday experience

### Project Library: the first screen

Use a clear list or compact grid with title, optional cover, last opened item, and last edited time. “Continue writing” takes the author directly back to the last document and position. Recent, pinned, and archived views plus search are sufficient initially; avoid a dashboard of productivity metrics.

Always offer **New project**, **Open project**, and **Import**. A project menu contains rename, duplicate, archive, and remove from library. Removing a library entry must be distinct from deleting its files. A missing folder gets a “Locate project” action. Duplicating creates an independent project identity, including independent chats and future edits.

New Project asks for a working title, with a suggested local destination. Language and an optional starting idea are easy to add or change; genre, templates, and AI setup can wait. “Blank” and “Help me explore” are useful starting choices. Creation immediately opens a usable project; no model connection or setup checklist is required to write manually.

Switching projects preserves the last document, scroll position, open discussion, and panel layout for each project. Autosave is flushed before closing or switching. Save failures are actionable and cannot be dismissed by falsely showing “Saved.” A compact project switcher remains available inside the workspace.

### Project Home: decide what to work on

The empty home asks **“What would you like to work on?”** Suggested activities include:

- Capture an idea or paste existing notes.
- Build a world or a rule that makes it distinctive.
- Create a character or develop a relationship.
- Explore a theme, reader promise, mystery, or hook.
- Plan an arc, chapter, or scene.
- Start writing.

These are entry points, not stages. The author can create a protagonist first, write a discovery scene, then infer world rules from it. A chapter can exist without an outline. An existing project home emphasizes “Continue…” and recent material, with at most a few useful next suggestions.

Use three stable navigation destinations: **Home**, **Story**, and **Manuscript**. Story contains searchable notes with views for cast, world, themes/promises, and plot. Authors can add ordinary notes, rename collections, and link items without needing a plugin framework or defining a schema. Reading mode belongs to Manuscript; “Needs attention” is a contextual inbox, not another mandatory destination.

```mermaid
flowchart TD
    Library[Project Library] --> Home[Project Home]
    Home --> Story[Story: notes, cast, world, themes, plot]
    Home --> Manuscript[Manuscript: chapters and scenes]
    Story <--> Manuscript
    Story --> Assistant[Contextual discussion and suggestions]
    Manuscript --> Assistant
    Assistant --> Review[Review and apply a specific change]
    Review --> Story
    Review --> Manuscript
    Manuscript --> Read[Read and export a chosen version]
```

### Creative activities: guidance without paperwork

A worldbuilding activity starts with a freeform brief, such as “Cultivation consumes memories.” The assistant can ask one useful follow-up or offer two or three distinct possibilities with their creative consequences. The author can discuss one, combine parts, edit it, or write their own answer. “Use this idea” saves a story note with links to related characters or scenes.

Optional prompts make the material useful: what the rule enables, what it costs, who benefits, and how the protagonist encounters it. Character prompts emphasize desire, pressure, contradictions, voice, and relationships before exhaustive biographies. Theme work asks how competing choices will express the theme. Hook work asks what the reader expects to learn or experience and how that expectation could be paid off.

AI suggestions and discarded alternatives remain available in history, but the workspace defaults to the author's chosen material. Do not make authors compare three alternatives for every minor sentence edit.

### A chapter editor that feels like writing

Keep the manuscript central. Use a compact collapsible chapter list on the left and a resizable assistant on the right. A short chapter brief or beat outline can sit above the prose or in a secondary view. Focus mode hides both side panels.

The toolbar offers writing actions, saved state, and the recognizable active model name with separate traits. Provider credentials and setup belong in Settings. Preserve an explicit model choice; do not hide configured models behind vague “creative/balanced” modes. The current project preference remains the starting default, while live discovery determines available models and capabilities.

Support familiar selection, copy/paste, find, undo/redo, paragraph formatting, scene breaks, and keyboard navigation. Use one editor instance per active document rather than remounting it whenever another panel changes. Load chapters individually; a continuous reading view can load the manuscript progressively.

Immediately after generation, show the draft and open its persistent chapter conversation with the scope set to the current draft and the composer ready: **“What would you like to change or discuss?”** The author gives feedback; the assistant responds when it is submitted. If the author has deliberately hidden the assistant in focus mode, show a quiet “Give feedback” action instead. An automatic paid critique is not required for this flow.

## 5. Chapter chat and feedback on selected text

This should be a defining V3 capability, included in the first working desktop slice.

### Overall chapter feedback

Each chapter has a persistent discussion. The composer normally shows **“Chapter 7 · current draft”** as its scope. The author can say:

> The second half feels rushed. Make the confrontation more emotionally difficult, but keep the ending.

The assistant can discuss the issue, identify relevant passages, and propose a small revision plan. The author can refine that plan through conversation. When edits are requested, show them as proposed changes with **Apply**, **Discard**, and **Rework**. Several changes can be reviewed individually; “Apply all” is only offered after checking the complete set for conflicts.

A conversational observation such as “I wonder whether the mentor should die” remains discussion until explicitly turned into a plan or change. A chapter-wide request does not imply permission to rewrite the entire chapter. A complete rewrite is a separate, clearly scoped action that creates a retained alternative.

### Feedback on words, sentences, or paragraphs

Selecting text reveals a small toolbar with **Give feedback**. Provide the same action in the right-click menu and through a configurable keyboard shortcut. Preserve normal Copy/Paste and accessible menu navigation; right-click must not be the only entry point.

Invoking it opens the chapter assistant with the selection quoted and highlighted. The scope chip says **“Selected passage”**, and clicking it jumps back to the passage. The author can type freely or choose a few shortcuts such as Clarify, Tighten, Change tone, Improve dialogue, or Explain.

The assistant may read surrounding context to understand the passage, but the **editable range remains the selection**. If a good revision requires changing adjacent text, it explains why and requests that expanded scope through a separate proposed change. It never silently widens the edit.

Example: select “He was very angry.” → “Show that he is hurt but trying to sound calm.” → inspect an inline before/after → apply it → continue discussing the same passage. A word selection can request alternatives or terminology feedback without replacing its paragraph.

Comments appear as subtle margin markers and threads in the assistant. The author can resolve, reopen, or keep a thread as a note. Changing chapters shows that chapter's discussion; a project discussion is separate and only included in a chapter request when relevant and explicit.

### Scope and history must survive real editing

Every request captures a saved document snapshot, the selected scope, model/settings, and context. A passage anchor contains the document and revision IDs, stable block IDs, start/end positions, and the exact selected text plus a hash. Positions use a documented text coordinate convention; JavaScript UTF-16 positions must never be treated as Rust UTF-8 byte offsets. Verify Unicode boundaries, Chinese text, combining characters, emoji, repeated sentences, and selections across paragraphs.

ProseMirror transaction mappings can keep a live highlight aligned while the author edits. They do not replace the Rust-side validation needed when applying a persisted suggestion after restart. A first implementation should mark a suggestion stale when its base changes. Later, it can permit verified non-overlapping rebasing; fuzzy matching the first occurrence of a quotation is never sufficient.

Applying a change checks the expected working-copy version and all target spans. It writes the new document revision and the suggestion decision in one database transaction. The editor reflects that result as one undoable action; Undo creates a new restoring revision rather than deleting history. If the target changed, show **“This passage has changed—review against the current text”**, retain the old suggestion, and offer a fresh proposal.

The author can continue typing while the assistant works. Request responses and project switches cannot redirect a suggestion to a different document. Stopping a request keeps recoverable partial output in the discussion, clearly incomplete. None of that output is silently applied.

## 6. Story awareness without a control room

### Keep a small, explicit story model

Use ordinary notes plus typed facts where structure helps. Distinguish:

| Kind of information | Meaning |
| --- | --- |
| Idea or alternative | Possibility the author has not adopted. |
| Intended story rule or private plan | Author-chosen material for future writing; may be hidden from characters and readers. |
| Established event or fact | Supported by an accepted manuscript passage or an explicit author assertion, with its source and applicable story time. |
| Character belief or knowledge | What a named character believes or knows as of a point in the story; it can be false. |
| Reader disclosure | When a fact or clue becomes available to the reader. |

Manual notes do not need to wait for a chapter to be approved. “Use as a story rule” is an explicit author decision. Facts extracted from generated prose remain proposals until reviewed. Unknown dates or knowledge states stay unknown instead of being invented during import or extraction.

This separates three useful coordinates: time in the fictional world, order of disclosure to readers, and the manuscript revision being discussed. Begin with chapter/scene references and optional temporal fields; do not require authors to timestamp every event.

### Compile context for the actual task

Build context in an explicit order: task and selected text; applicable story rules and terminology; current POV knowledge and continuity; relevant prior prose and summaries; selected characters/locations; active promises and chapter intent; then optional retrieved notes. Pack within the chosen provider's available budget, recording exclusions as well as included sources.

Filter future disclosures and private author intentions before retrieval results reach a drafting request. Planning discussions can access a broader horizon with clear labels. A deliberate foreshadowing instruction can be included without giving a POV character the secret. Treat conversation history and quoted passages as subject to the same scope rules; filtering the story database alone is insufficient.

Start with exact IDs, links, recent prose, and SQLite full-text search. Add embeddings only if evaluation reveals a retrieval problem they solve. “Used from your story” explains sources in author language; detailed prompt receipts remain inspectable. This directly addresses the current compiler's documented missing prior prose and pinned-thread text.

### Review consequences, not a wall of warnings

After accepting a substantial change, offer “Review story changes.” Propose updated summaries, changed facts, and relevant later passages. Each item explains the consequence and links to evidence: “Chapter 12 assumes Mei still has the key; this revision gives it away in chapter 8.”

The author can adopt a fact, correct it, preserve an intentional contradiction, or defer a noncritical issue. A scoped exception needs a reason and source version so it cannot excuse unrelated future problems. If critical continuity remains unresolved, manual writing remains available, while assisted continuation waits for review of the relevant source chapter. Branch-aware generation is deferred; V3's first release has no provisional-branch bypass.

“Mark ready” preserves a reviewed chapter snapshot and an identified story-state boundary. Later working edits leave that snapshot intact until a replacement is ready. Stale audits or unresolved critical story changes prevent a newer version from inheriting readiness. The interface explains the action needed, such as “Review what changed before continuing,” rather than exposing “settlement” or “dirty boundary.” Quality advice is explained as advice; mechanical checks, failed checks, and checks never run remain distinguishable.

Decisions on facts extracted from that chapter can be reviewed and staged separately. Finalizing the chapter atomically records the chosen prose revision, accepted fact/belief/disclosure/promise changes, evidence links, actual summary, and ready/continuity pointers. Either this set succeeds together or the previous authoritative boundary remains. Saving prose or applying a suggested edit does not perform this finalization. Independently authored story rules remain possible, with their own explicit revision and provenance.

Default manuscript export uses chosen ready revisions and lists any omitted chapters. An explicit “Export working draft” can include unfinished text with a clear draft label; it must never be an automatic fallback or establish canon. “Released” is an optional publication record, separate from readiness, and does not claim the app published anything.

## 7. Why this desktop stack

| Choice | Recommendation and tradeoff |
| --- | --- |
| Tauri 2 | Recommended host. It combines Rust with an HTML interface in an OS WebView and supports native app integration. This fits the requested Rust core and desktop delivery. Actual editing behavior must be qualified on the target OS. [Tauri architecture](https://v2.tauri.app/concept/architecture/) |
| React + TypeScript + Vite | Recommended single UI implementation. React is a practical choice for composing the document editor, anchored threads, suggestions, and panels. This is an engineering judgment, not evidence that React is inherently a better editor than Svelte. Vite builds local assets; no production frontend server is needed. |
| Tiptap / ProseMirror | Recommended editor foundation. Its schema, document tree, selections, and transactions fit structured prose and anchored edits. Use the open-source core and implement local feedback/patch storage; do not assume commercial collaboration or AI extensions are included. [Editor concepts](https://tiptap.dev/docs/editor/core-concepts/introduction), [core license](https://github.com/ueberdosis/tiptap/blob/main/LICENSE.md) |
| Electron | Credible fallback if a concrete OS WebView limitation blocks the required editing experience. It uses Chromium renderers and a Node-capable main process; coupling that to Rust adds an integration boundary we do not need initially. Keep one host, not parallel Electron and Tauri products. [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model) |
| All-Rust UI | Do not choose it for V3's initial editor. The selection, rich-text, IME, and review experience would need separate qualification and could consume effort better spent on the writing workflow. This is a scope decision, not a claim that Rust UI frameworks cannot support editing. |

The installed app embeds its interface assets. Rust owns persistence and provider work. The author does not need a Node runtime for the application itself, though an independently installed provider CLI may have its own dependencies. Start with Windows, matching the current working environment; qualify additional operating systems before promising support.

## 8. A deliberately small Rust architecture

```mermaid
flowchart TB
    UI[React + Tiptap desktop interface] -->|Commands and response channels| Host[Thin Tauri host]
    Host --> Core[One Rust core library]
    Core --> Storage[Project SQLite database]
    Core --> Providers[CLI and HTTP provider adapters]
    Core --> Files[Native project, backup, import, export operations]
    Harness[Headless tests and mock provider] --> Core
```

Use Tauri commands for requests and channels for streamed progress/output, with operation and document IDs. Keep the domain library independent of Tauri so tests call it directly. A local HTTP server is unnecessary for this desktop product; add a separate API host only if a later requirement justifies it. [Calling Rust from the frontend](https://v2.tauri.app/develop/calling-rust/).

Begin with a thin host crate and **one core crate**, organized into modules for projects, documents/revisions, story/planning, feedback/patches, context, providers/jobs, storage, and export. These are ownership boundaries, not a reason to create eight frameworks or services. Use ordinary functions, explicit structs/enums, and SQL transactions. Tokio, serde, rusqlite, and an HTTP client such as reqwest are sufficient starting building blocks; choose and pin exact versions during the qualification slice.

### Storage and documents

Store one SQLite database per project in a normal project folder. Keep the library registry and application preferences in app configuration, and credentials in OS-backed secure storage. Project backups contain manuscript and history, not provider secrets. Project titles do not determine internal identity or require renaming storage files.

Use a versioned editor JSON schema with stable block IDs as the document source of truth. Plain text, Markdown, search indexes, and embeddings are derived projections. Preserve supported formatting and comments without round-tripping the authoritative document through Markdown. Store suggestions separately so pending edits cannot leak into exports or model context as accepted text.

Record the source version and rebuild status of each derived projection. Never use a stale search result as current evidence: revalidate its source revision, fall back to exact stored content, or explain that search is rebuilding. Provide a rebuild path from stored documents and accepted story records. Approved narrative summaries are reviewed content, not disposable indexes; rebuilding a cache must not silently replace them. This needs version checks and ordinary jobs, not an outbox framework.

Working copies autosave; significant actions produce immutable snapshots with parent revision IDs. Do not create a permanent snapshot per keystroke. Chat requests first checkpoint the current document so their target is stable. Suggested entities include projects, story notes/facts/links, chapters/documents/revisions, discussions/messages/anchors/suggestions, generation runs/context receipts, and review decisions. This is a conceptual inventory, not a mandate for one table per noun.

Use SQLite foreign keys, ordered transactional migrations, WAL where appropriate, and the backup API for consistent live backups. Keep database work off the UI and async executor through a small dedicated blocking worker per open project, with short transactions and no network await while a transaction is held. rusqlite's connection is `Send` but not `Sync`; it should not become an arbitrary shared connection across tasks. [rusqlite Connection](https://docs.rs/rusqlite/latest/rusqlite/struct.Connection.html).

A single application instance owns each writable project session; extra windows must share that session or open read-only. Restore validates a staged snapshot, closes the active session, keeps a recovery copy, and swaps only after checks succeed. Backups are explicit snapshots; copying a live database file or relying on a cloud folder is not a substitute.

### Providers and operations

Retain CLI-first access and configured HTTP alternatives behind one capability-aware adapter interface: discovery, generation, structured output where supported, streaming, and cancellation. Unsupported reasoning, service tiers, or structured output must be visible or disabled rather than silently ignored. Keep recognizable model names and cached discovery; opening the picker should not launch every CLI.

Start with the deterministic mock, the preferred CLI integration, and one broadly useful HTTP adapter. Port the rest against shared contract fixtures instead of duplicating orchestration. Preserve the current configured model preference when available; do not turn a cached catalog entry into a claim of live availability.

Persist the run ID, exact request, source snapshot, model settings, and context receipt before starting work. Checkpoint streamed output and distinguish received text from durably saved text. After a crash, recover the last checkpoint as incomplete; do not promise recovery of bytes that had not reached storage. Events update the UI, while the database remains authoritative when the UI reconnects.

Cancellation must stop upstream work and prevent a late result from applying. Test descendant CLI processes on Windows as well as the immediate child; dropping a Tokio process handle is not automatically cancellation. The exact process-tree mechanism is part of the adapter qualification. A retry with the same frozen request is reproducible input, not a guarantee of identical model output or resumable provider state. [Tokio process behavior](https://docs.rs/tokio/latest/tokio/process/struct.Command.html).

Keep permissions narrow: bundled local UI, validated command arguments and document ownership, safe handling of imported rich text, and provider secrets outside the renderer. These are implementation boundaries, not extra permission dialogs in ordinary writing flows.

## 9. What carries forward, and what changes

| Keep from V2 | Simplify or redesign for V3 |
| --- | --- |
| Explicit acceptance, candidate history, immutable revisions, atomic pointer changes. | Replace technical Commit/Settlement/L2 presentation with specific author actions and readable consequences. |
| Exact request/context receipts, durable run IDs, honest failures and cancellation. | Show this information through contextual details rather than permanent status panels. |
| Evidence-bound facts, deterministic checks, separate model review, continuity boundaries. | Make creative exploration unrestricted while clearly marking readiness and settled continuity. |
| Mock-provider tests and injected persistence/recovery failures. | Port behavior contracts, not every existing REST route and old workflow screen. |
| CLI model choice, traits, cached discovery, approved-version export safety. | Keep one UI implementation and add an explicitly labeled working-draft export path if included. |

V3's free-order creation, author-facing state labels, chapter discussion, selection edits, and optional draft export are proposed product changes. They must be specified explicitly before implementation rather than treated as already allowed by the V2 workflow document. The Rust rewrite should retain the safety guarantees while revisiting the old sequence of operations.

Defer autonomous whole-book generation, a workflow/agent builder, multi-agent character simulation, graph databases, cloud collaboration, hosted vector infrastructure, publishing integrations, and productivity analytics. Add simple release planning only after the writing and revision loop is useful. Templates may guide craft; they must not become a twelve-stage required process.

## 10. Import V2 safely; do not rewrite its database in place

Create V3 separately and import a consistent V2 snapshot into a new project. If V2 stores multiple projects together, let the author select projects and create an independent V3 project for each. Keep the original database and a raw legacy archive available for recovery.

The importer must inventory and account for projects, story material, chapters, working prose and plans, all draft/plan revisions, options, approved pointers, runs, receipts, audits, proposals, decisions, and unresolved continuity boundaries. Existing UUIDs can be retained or mapped explicitly; do not silently reinterpret enum strings or assign missing knowledge dates. Preserve unsupported legacy metadata in a read-only archive with a clear report of what is not active in V3.

Convert plain prose into the restricted editor schema with stable paragraph IDs. Compare text and hashes under a documented newline conversion, preserve the original bytes, and validate references and approved-version mappings. An interrupted import leaves no half-installed library entry. Retrying the same source snapshot should identify the prior import instead of silently duplicating it.

Show a preview and final report with project/chapter/revision counts, mapped approvals, working-copy checks, omissions, and unresolved issues. Test representative databases, including interrupted runs, unapproved chapters, newer working text over an older approved snapshot, and multiple projects. Do not retire V2 until the user's projects pass import, reopen, backup/restore, and export checks in V3.

## 11. Delivery plan with exit criteria

| Milestone | Concrete result | Exit criterion |
| --- | --- | --- |
| 1. Desktop editor qualification | Installed Tauri window, single rich editor, small Rust storage core, mock feedback, selection/diff prototype. | IME, Unicode selections, clipboard, undo, resize, focus, and a long chapter work in the real Windows WebView. Switch host only for a demonstrated blocker. |
| 2. Complete creative loop | Library, New/Open/Rename/Archive, free-order notes, chapter writing, whole-chapter chat, selected-text feedback, apply/discard/undo, autosave, restart, draft export. | Create two projects, start each differently, revise a paragraph, switch and restart without losing text, selection context, or accepted changes. |
| 3. Story-aware generation | Capability adapters, real Stop/retry, scoped context including prior prose and threads, story facts, promises, checks, ready snapshots and approved export. | Mock contract suite passes; a controlled live-provider trial confirms discovery, settings, streaming, cancellation, and exact source binding. |
| 4. Long-story revision and migration | Impact review, continuity reconciliation, V2 import, backup/restore, reading modes. | Earlier chapter changes preserve later prose and flag affected evidence; representative V2 snapshots import with accounted-for content and ready pointers. |
| 5. Author trial and release | Packaged build, actual projects, focused interaction refinement, release notes and recovery instructions. | The author completes recurring work without technical workflow coaching; release gates below pass. Additional providers/OS support follow explicit qualification. |

Milestones 1 and 2 should precede a broad provider or canon port. This deliberately changes V2's implementation ordering: validate the new desktop authoring experience with a minimal safe core, then expand the engine. Do not wire a fresh UI to incompatible mutation semantics merely to make a demo look complete.

Keep implementation tasks small enough to review independently. Estimate dates after measuring the editor slice and migration inventory; a calendar estimate before those checks would hide the two largest uncertainties.

### Acceptance scenarios that matter

1. **Projects:** create three projects, resume the correct chapter in each, rename/archive/open a moved project, and recover from a failed save without cross-project content leakage.
2. **Free order:** one project starts with a character, one with a world rule, one directly with prose. All reach a useful first artifact without completing other categories.
3. **Overall feedback:** discuss pacing, refine the requested change, preview several edits, apply only one, and retain the discussion after restart.
4. **Selection feedback:** exercise word, sentence, paragraph, multi-paragraph, repeated-text, Chinese, emoji, and formatted selections. A scoped edit changes nothing outside its allowed range.
5. **Concurrent edits:** type while a response streams, modify its target, switch chapters/projects, cancel, restart, and then attempt application. Stale or wrong-document results cannot overwrite current text.
6. **Story knowledge:** a character must not use a secret learned later; a reader-visible clue need not be character knowledge; a false belief must not become world truth. Private chat context must obey the same rules.
7. **Revision impact:** change an earlier injury, possession, or revelation; preserve later drafts, identify linked contradictions, and require renewed readiness where relevant.
8. **Recovery and import:** disk-write failure, interrupted import, invalid backup, provider termination, and missing CLI produce recoverable states with accurate saved/unsaved indicators.
9. **Export:** default export follows selected ready pointers, excludes pending suggestions, and discloses omissions. Working-draft export is explicit and clearly labeled.

Proposed usability targets, to validate rather than advertise: a blank project usable within a minute; recent project switching in at most two actions; ordinary writing without encountering raw IDs, JSON, or internal pipeline terminology. Correctness targets are zero unintended edits outside selection and no loss of content acknowledged as saved. Measure latency and recovery behavior on named hardware and representative manuscripts before setting performance promises.

Test the Rust core with deterministic providers, SQLite fixtures, fault injection, and imported project samples; test editor behavior in the frontend; test the installed app separately. Tauri's mock runtime does not exercise its native WebView, so passing unit tests cannot qualify native editing. [Tauri testing guidance](https://v2.tauri.app/develop/tests/).

Evaluate writing quality separately through chapter reading, continuity/knowledge fixtures, revision tasks, and author judgment across several sessions. Do not equate a green integration suite or a model's own quality score with a satisfying novel.

For the later story engine evaluation, use hand-checked changes with known affected scenes. Measure affected-scene recall, unnecessary edits, remaining contradictions, agreement between prose and recorded facts, character-knowledge errors, and accuracy of cited evidence spans. Verify that rebuilding deterministic projections reproduces the same content and that crash recovery respects saved boundaries. Full-novel evaluations should repeat across books and model runs; many chapters from one book do not establish independent book-level results. These are proposed evaluation dimensions, not benchmark results or prerequisites for the initial editor experiment. R1:606–683.

## 12. Decision proposed

Proceed with **Tauri + Rust + React/Tiptap**, a **library-first, free-order project workspace**, and an editor whose **chapter conversation and selected-text feedback share one durable revision system**. Use the new research to improve context, knowledge boundaries, promises, and revision consequences behind that experience.

The next implementation unit would be the desktop editor qualification and complete creative loop—not a wholesale translation of V2. This proposal does not scaffold V3, modify V2 behavior, or establish that the chosen editor stack has already passed qualification.
