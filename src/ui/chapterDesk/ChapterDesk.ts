import { handleWorkflowKey } from "../workflowKeyboard.js";
import { toGenerationRequestBody } from "../studio/studioModelSelection.js";
import {
  busyActionLabel,
  facetLabel,
  phaseLabel,
  statusAriaLabel,
  statusIcon,
  threadKindLabel,
  toneFromLabel,
} from "../studio/statusDisplay.js";
import { deskRootClass, loadDeskChrome, persistDeskChrome, type DeskChrome } from "../studio/deskLayout.js";
import { canonCards, runCards, threadCards } from "../studio/inspectCards.js";
import type { ModelPickerSelection } from "../modelPicker/modelPickerState.js";
import { createSequencedSaver, saveStatusLabel, type SaveStatus } from "./deskAutosave.js";

export interface ChapterDeskOptions {
  apiBaseUrl?: string;
  chapterId?: string;
  projectId?: string;
  modelName?: string;
  getSelection?: () => ModelPickerSelection;
}

type LoopPhase = "plan" | "write" | "finalize";
type EvidenceTab = "context" | "audit" | "canon" | "threads";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function json(value: unknown): string {
  return escapeHtml(JSON.stringify(value, null, 2));
}

type FindingView = {
  id: string;
  severity: string;
  type: string;
  message: string;
  quoted_span?: string | null;
  suggested_fix?: string | null;
  waivers?: Array<{ id: string; rationale: string }>;
};

type SpineThread = { id: string; title: string; target_resolution_chapter?: number | null; introduced_chapter?: number | null };
type BeatRow = { id?: string; order: number; instruction: string; expected_characters?: string[]; target_words?: number };

function spineWidget(title: string, marker: string, items: SpineThread[] | undefined): string {
  if (!items?.length) return "";
  const kind = threadKindLabel(title);
  return `<section class="cd-spine-threads" aria-label="${escapeHtml(title)}">
    <h3>${escapeHtml(title)}</h3>
    <ul>${items.map((thread) => `<li>
      <span class="studio-pill" data-tone="${toneFromLabel(title)}" aria-label="${escapeHtml(statusAriaLabel(kind, thread.title))}">
        <span aria-hidden="true">${marker}</span>
        <span>${escapeHtml(thread.title)}</span>
      </span>
      ${thread.target_resolution_chapter ? ` · ch.${thread.target_resolution_chapter}` : ""}
      <button type="button" class="studio-btn" data-pin-thread="${escapeHtml(thread.id)}">Pin</button>
    </li>`).join("")}</ul>
  </section>`;
}

function inspectCardList(cards: ReturnType<typeof canonCards>, emptyTitle: string, emptyBody: string): string {
  if (!cards.length) return `<p class="studio-empty"><strong>${escapeHtml(emptyTitle)}</strong>${escapeHtml(emptyBody)}</p>`;
  return cards.map((card) => `<article class="cd-card">
    <strong>${escapeHtml(card.title)}</strong>
    <p class="cd-muted">${escapeHtml(card.meta)}</p>
    ${card.detail ? `<p>${escapeHtml(card.detail)}</p>` : ""}
  </article>`).join("");
}

export function createChapterDesk(container: HTMLElement, options: ChapterDeskOptions = {}): { destroy: () => void } {
  const api = options.apiBaseUrl || "/api";
  let chapterId = options.chapterId || "";
  const projectId = options.projectId || "";
  const modelName = options.modelName;
  const getSelection = options.getSelection;

  function generationBody(extra: Record<string, unknown> = {}): Record<string, unknown> {
    const selection = getSelection?.();
    const fromPicker = selection
      ? toGenerationRequestBody(selection)
      : modelName
        ? { model: modelName, modelName }
        : {};
    return { ...fromPicker, ...extra };
  }
  let tab: EvidenceTab = "context";
  let phase: LoopPhase = "plan";
  let phaseTouched = false;
  let generating = false;
  let busyAction = "";
  let focused = 0;
  let error = "";
  let snapshot: Record<string, unknown> | null = null;
  let saveStatus: SaveStatus = "idle";
  let workingBeats: BeatRow[] = [];
  let workingPlanFields: Record<string, unknown> = {};
  let workingPlanSourceOptionId = "";
  let hasLocalPlan = false;
  let workingProse = "";
  let actualSummary = "";
  let proseRevision = 0;
  let activeRunId = "";
  let stopping = false;
  let pinnedThreadIds: string[] = [];
  const layoutKey = "wsv2.desk.layout";
  let chrome: DeskChrome = loadDeskChrome(localStorage, typeof window === "undefined" ? 0 : window.innerWidth);

  const root = document.createElement("div");
  root.className = deskRootClass(chrome);
  container.appendChild(root);

  function applyLayout(): void {
    try {
      const stored = JSON.parse(localStorage.getItem(layoutKey) || "null") as { left?: number; right?: number } | null;
      if (stored?.left) root.style.setProperty("--cd-left", `${stored.left}px`);
      if (stored?.right) root.style.setProperty("--cd-right", `${stored.right}px`);
    } catch {
      // Ignore unreadable layout prefs.
    }
  }

  async function load(): Promise<void> {
    if (!chapterId) {
      render();
      return;
    }
    const res = await fetch(`${api}/chapters/${chapterId}/desk`);
    const jsonRes = await res.json() as { data?: Record<string, unknown>; error?: string; success?: boolean };
    if (!res.ok || jsonRes.success === false) {
      error = jsonRes.error || "Unable to load chapter desk";
      snapshot = null;
      render();
      return;
    }
    snapshot = jsonRes.data || null;
    error = "";
    const chapter = snapshot?.chapter as {
      beats?: BeatRow[];
      working_plan_json?: { beats?: BeatRow[]; active_plot_thread_ids?: string[] };
      active_plot_thread_ids?: string[];
    } | undefined;
    // Refresh candidates and evidence without replacing the author's buffer,
    // even when this snapshot was captured before the latest autosave.
    if (!hasLocalPlan) {
      const working = chapter?.working_plan_json;
      workingPlanFields = { ...(working as Record<string, unknown> | undefined) };
      workingPlanSourceOptionId = String(workingPlanFields.sourceOptionId || workingPlanFields.source_option_id || "");
      workingBeats = (working?.beats || chapter?.beats || []).map((beat, index) => ({
        id: beat.id || `beat-${index + 1}`,
        order: beat.order || index + 1,
        instruction: beat.instruction || "",
        expected_characters: beat.expected_characters || [],
        target_words: beat.target_words || 500,
      }));
      pinnedThreadIds = working?.active_plot_thread_ids || chapter?.active_plot_thread_ids || [];
    }
    const loadedProse = (snapshot?.workingProse as { prose?: string } | undefined)?.prose || "";
    if (proseRevision === 0) workingProse = loadedProse;
    const state = snapshot?.state as { plan?: string; draft?: string; settlement?: string } | undefined;
    if (!phaseTouched) {
      if (state?.settlement === "pending" || state?.draft === "approved") phase = "finalize";
      else if (state?.plan === "committed") phase = "write";
      phaseTouched = true;
    }
    render();
  }

  async function put(url: string, body: unknown = {}): Promise<Record<string, unknown>> {
    const res = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const jsonRes = await res.json() as { data?: Record<string, unknown>; error?: string; success?: boolean };
    if (!res.ok || jsonRes.success === false) throw new Error(jsonRes.error || `Request failed: ${url}`);
    return jsonRes.data || {};
  }

  function workingPlanPayload(): Record<string, unknown> {
    const chapter = snapshot?.chapter as Record<string, unknown> | undefined;
    const existing = (chapter?.working_plan_json as Record<string, unknown> | undefined) || {};
    return {
      ...existing,
      ...workingPlanFields,
      title: workingPlanFields.title || existing.title || chapter?.title,
      summary: workingPlanFields.summary || existing.summary || chapter?.summary,
      beats: workingBeats,
      active_plot_thread_ids: pinnedThreadIds,
      ...(workingPlanSourceOptionId ? {
        sourceOptionId: workingPlanSourceOptionId,
        source_option_id: workingPlanSourceOptionId,
      } : {}),
    };
  }

  function paintSaveStatus(): void {
    const node = root.querySelector("[data-save-status]");
    if (node) node.textContent = saveStatusLabel(saveStatus);
  }

  async function persistWorkingPlan(payload = workingPlanPayload()): Promise<void> {
    if (!chapterId) return;
    saveStatus = "saving";
    paintSaveStatus();
    try {
      await put(`${api}/chapters/${chapterId}/working-plan`, payload);
      saveStatus = "saved";
    } catch (err) {
      saveStatus = "failed";
      error = err instanceof Error ? err.message : String(err);
      paintSaveStatus();
      throw err;
    }
    paintSaveStatus();
  }

  async function persistWorkingProse(prose: string): Promise<void> {
    if (!chapterId) return;
    saveStatus = "saving";
    paintSaveStatus();
    try {
      await put(`${api}/chapters/${chapterId}/working-prose`, { prose });
      saveStatus = "saved";
    } catch (err) {
      saveStatus = "failed";
      error = err instanceof Error ? err.message : String(err);
      paintSaveStatus();
      throw err;
    }
    paintSaveStatus();
  }

  const planSaver = createSequencedSaver<Record<string, unknown>>(async (payload) => { await persistWorkingPlan(payload); });
  const proseSaver = createSequencedSaver<string>(async (prose) => { await persistWorkingProse(prose); });

  function flushSaves(): void {
    void Promise.all([proseSaver.flush(), planSaver.flush()]).catch(() => undefined);
  }

  function flushSavesStrict(): Promise<void> {
    return Promise.all([proseSaver.flush(), planSaver.flush()]).then(() => undefined);
  }

  function newRunId(): string {
    return typeof crypto?.randomUUID === "function"
      ? crypto.randomUUID()
      : `desk-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function post(url: string, body: unknown = {}): Promise<Record<string, unknown>> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const jsonRes = await res.json() as { data?: Record<string, unknown>; error?: string; success?: boolean };
    if (!res.ok || jsonRes.success === false) throw new Error(jsonRes.error || `Request failed: ${url}`);
    return jsonRes.data || {};
  }

  function planOptions(): Array<{ id: string; title: string; summary?: string; status?: string; payload?: Record<string, unknown> }> {
    return (snapshot?.planOptions as Array<{ id: string; title: string; summary?: string; status?: string; payload?: Record<string, unknown> }>) || [];
  }

  function spineChapters(): Array<{ id: string; chapter_number: number; title: string; approved_draft_id?: string | null }> {
    return (snapshot?.chapters as Array<{ id: string; chapter_number: number; title: string; approved_draft_id?: string | null }>) || [];
  }

  function actionButton(action: string, idleLabel: string, extraDisabled = false, primary = false): string {
    const isBusy = generating && busyAction === action;
    const disabled = generating || extraDisabled;
    const cls = primary ? "studio-btn studio-btn-primary cd-primary" : "studio-btn";
    return `<button type="button" class="${cls}" data-action="${action}" ${disabled ? "disabled" : ""} aria-busy="${isBusy}">${isBusy ? busyActionLabel(action, idleLabel) : idleLabel}</button>`;
  }

  function persistChrome(): void {
    persistDeskChrome(chrome, localStorage);
    root.className = deskRootClass(chrome);
  }

  function evidenceHtml(): string {
    if (!snapshot) return "<p class=\"studio-empty\"><strong>No chapter loaded</strong>Select a chapter in the spine to inspect evidence.</p>";
    if (tab === "context") {
      const receipt = snapshot.receipt as {
        id?: string;
        includedSources?: Array<{ id?: string; kind?: string; reason?: string }>;
        droppedSources?: Array<{ id?: string; kind?: string; dropReason?: string; reason?: string }>;
        systemMessage?: string;
        userMessage?: string;
        providerOptions?: unknown;
      } | null;
      if (!receipt) return "<p class=\"studio-empty\"><strong>No frozen receipt yet</strong>Write a draft to freeze application-authored context. Raw V2 messages stay behind the details below after the first run.</p>";
      const included = receipt.includedSources || [];
      const dropped = receipt.droppedSources || [];
      return `
        <p><strong>Receipt</strong> ${escapeHtml(receipt.id || "")}</p>
        <h3>Included sources</h3>
        <ul>${included.map((source) => `<li>${escapeHtml(source.kind || "")}: ${escapeHtml(source.id || "")} — ${escapeHtml(source.reason || "")}</li>`).join("") || "<li class=\"cd-muted\">None</li>"}</ul>
        <h3>Dropped sources</h3>
        <ul>${dropped.map((source) => `<li>${escapeHtml(source.kind || "")}: ${escapeHtml(source.id || "")} — ${escapeHtml(source.dropReason || source.reason || "")}</li>`).join("") || "<li class=\"cd-muted\">None</li>"}</ul>
        <details><summary>Show V2 messages</summary><pre>${escapeHtml(receipt.systemMessage || "")}</pre><pre>${escapeHtml(receipt.userMessage || "")}</pre></details>
        <details><summary>Provider options</summary><pre>${json(receipt.providerOptions || {})}</pre></details>
      `;
    }
    if (tab === "canon") {
      return inspectCardList(canonCards(snapshot.canon), "No canon entities yet", "Commit characters and world from Story Setup to populate this list.");
    }
    return inspectCardList(threadCards(snapshot.threads), "No plot threads yet", "Generate plot threads in Story Setup, then pin overdue or due-soon threads in the spine.");
  }

  function auditPanel(): string {
    if (!snapshot) return `<p class="cd-muted">Open a chapter to inspect audit evidence.</p>`;
    const l2Status = String(snapshot.l2Status || "not_run");
    const l1 = snapshot.l1 as { status?: string; summary?: string | null } | null;
    const findings = (snapshot.findings as FindingView[] | undefined) || [];
    const l2Findings = (snapshot.l2Findings as FindingView[] | undefined) || [];
    const repairOffered = Boolean(snapshot.repairOffered);
    const findingCard = (finding: FindingView, layer: string) => {
      const waived = (finding.waivers || []).length > 0;
      return `<article class="cd-finding" data-finding-id="${escapeHtml(finding.id)}" data-span="${escapeHtml(finding.quoted_span || "")}" aria-label="${escapeHtml(statusAriaLabel(`${layer} finding`, `${finding.severity} ${finding.type}`))}">
        <p><span class="studio-pill" data-tone="${toneFromLabel(finding.severity)}"><span aria-hidden="true">${statusIcon(toneFromLabel(finding.severity))}</span><span>${escapeHtml(finding.severity)}</span></span> <strong>${escapeHtml(layer)}</strong> · ${escapeHtml(finding.type)}</p>
        <p>${escapeHtml(finding.message)}</p>
        ${finding.quoted_span ? `<blockquote>${escapeHtml(finding.quoted_span)}</blockquote>` : ""}
        ${finding.suggested_fix ? `<p class="cd-muted">${escapeHtml(finding.suggested_fix)}</p>` : ""}
        ${waived ? `<p class="cd-muted">Waived: ${escapeHtml(finding.waivers!.map((w) => w.rationale).join("; "))}</p>` : ""}
        ${layer === "L1" ? `<button type="button" class="studio-btn" data-waiver="${escapeHtml(finding.id)}" ${generating ? "disabled" : ""}>Record waiver</button>` : ""}
        ${layer === "L1" ? `<button type="button" class="studio-btn" data-repair="${escapeHtml(finding.id)}" ${generating || repairOffered ? "disabled" : ""} aria-busy="${generating && busyAction === "repair"}">${generating && busyAction === "repair" ? "Generating…" : repairOffered ? "Repair offered" : "Repair"}</button>` : ""}
      </article>`;
    };
    return `
      <p>L1: <strong>${escapeHtml(l1?.status || "not_run")}</strong>${l1?.summary ? ` — ${escapeHtml(l1.summary)}` : ""}</p>
      ${findings.map((finding) => findingCard(finding, "L1")).join("") || "<p class=\"studio-empty\"><strong>No L1 findings yet</strong>Run L1 from Finalize after a complete draft.</p>"}
      <p>L2: <strong>${escapeHtml(l2Status === "passed" ? "passed" : `${l2Status} (not passed)`)}</strong></p>
      ${l2Findings.map((finding) => findingCard(finding, "L2")).join("")}
    `;
  }

  function render(): void {
    applyLayout();
    const chapter = snapshot?.chapter as { title?: string; chapter_number?: number; beats?: Array<{ id: string; order: number; instruction: string }>; approved_draft_id?: string | null } | undefined;
    const beats = chapter?.beats || [];
    const segments = (snapshot?.segments as Array<{ id: string; beat_id: string; sequence: number; prose?: string }> | undefined) || [];
    const latestDraft = snapshot?.latestDraft as { id?: string; is_partial?: boolean } | undefined;
    const latestRun = snapshot?.latestRun as { id?: string; stage?: string; status?: string; resumed_from_run_id?: string | null } | undefined;
    const interrupted = latestRun?.stage === "draft" && latestRun.status === "interrupted";
    const queuedResume = latestRun?.stage === "draft" && latestRun.status === "queued" && Boolean(latestRun.resumed_from_run_id);
    const state = snapshot?.state as Record<string, unknown> | undefined;
    const optionsList = planOptions();
    const focusedOption = optionsList[focused] || optionsList[0];
    const proposals = (snapshot?.proposals as Array<{ id: string; kind: string; decision: string; criticality?: string; quoted_evidence?: string | null; origin?: string; source_draft_id?: string | null }>) || [];
    const approvedDraftId = String(chapter?.approved_draft_id || "");
    const hasStaleAnalyzerProposal = Boolean(approvedDraftId) && proposals.some((proposal) =>
      proposal.origin === "analyzer"
      && Boolean(proposal.source_draft_id)
      && proposal.source_draft_id !== approvedDraftId
      && (proposal.decision === "pending" || proposal.decision === "deferred"));
    const l2Status = String(snapshot?.l2Status || "not_run");
    const pillText = generating ? "Generating" : String(snapshot?.pill || "Idle");
    const pillTone = toneFromLabel(pillText);
    const generationFacet = generating ? "running" : String(state?.generation || "idle");
    const primary = (snapshot?.primaryAction as { action?: string; label?: string } | undefined) || { action: "commit-plan", label: "Commit plan" };
    const facets = [
      ["generation", generationFacet],
      ["plan", String(state?.plan || "missing")],
      ["draft", String(state?.draft || "none")],
      ["audit", String(state?.audit || "required")],
      ["settlement", String(state?.settlement || "not_started")],
      ["continuity", String(state?.continuity || "clean")],
    ] as const;
    const beatEditors = workingBeats.map((beat, index) => `
      <article class="cd-beat cd-beat-edit">
        <label>Beat ${beat.order} instruction
          <textarea data-beat-field="instruction" data-beat-index="${index}">${escapeHtml(beat.instruction)}</textarea>
        </label>
        <label>Expected characters
          <input data-beat-field="expected_characters" data-beat-index="${index}" value="${escapeHtml((beat.expected_characters || []).join(", "))}">
        </label>
        <label>Target words
          <input type="number" data-beat-field="target_words" data-beat-index="${index}" value="${beat.target_words || 500}">
        </label>
      </article>
    `).join("");
    const spine = snapshot?.spineThreads as { overdue?: SpineThread[]; pinned?: SpineThread[]; dueSoon?: SpineThread[]; recentlyResolved?: SpineThread[] } | undefined;
    const threadEmpty = !spine?.overdue?.length && !spine?.pinned?.length && !spine?.dueSoon?.length && !spine?.recentlyResolved?.length;
    root.className = deskRootClass(chrome);
    root.innerHTML = `
      <aside class="cd-pane" aria-label="Chapter spine">
        <div class="cd-status" role="status" aria-live="polite" data-busy="${generating}" aria-label="${escapeHtml(statusAriaLabel("Generation status", pillText))}">
          <span class="studio-pill" data-tone="${pillTone}">
            <span class="cd-status-icon" aria-hidden="true">${statusIcon(pillTone)}</span>
            <span>${escapeHtml(pillText)}</span>
          </span>
        </div>
        <p class="cd-save" data-save-status>${escapeHtml(saveStatusLabel(saveStatus))}</p>
        ${error ? `<p class="cd-error">${escapeHtml(error)}</p>` : ""}
        <h2 class="cd-chapter-title">${escapeHtml(chapter?.title || "No chapter selected")}</h2>
        ${!chapter ? `<p class="studio-empty"><strong>Pick a chapter</strong>Use the list below, or finish Story Setup if this project has no outline yet.</p>` : ""}
        <div class="cd-facets" aria-label="Workflow facets">
          ${facets.map(([key, value]) => `<span class="studio-pill" data-tone="${toneFromLabel(value)}" aria-label="${escapeHtml(statusAriaLabel(facetLabel(key), value))}"><span aria-hidden="true">${statusIcon(toneFromLabel(value))}</span><span>${escapeHtml(facetLabel(key))}: ${escapeHtml(value)}</span></span>`).join("")}
        </div>
        ${state?.continuity === "at_risk" ? `<p class="cd-continuity-warning">Continuity is at risk. <button type="button" class="studio-btn" data-action="reconcile" ${generating ? "disabled" : ""}>Reconcile continuity</button></p>` : ""}
        <ol class="cd-spine-list">
          ${spineChapters().map((item) => `<li><a href="/chapter-desk?projectId=${escapeHtml(projectId)}&chapterId=${escapeHtml(item.id)}" aria-current="${item.id === chapterId ? "page" : "false"}">${item.chapter_number}. ${escapeHtml(item.title)}${item.approved_draft_id ? " ✓" : ""}</a></li>`).join("") || "<li class=\"studio-empty\">No chapters yet. Generate arcs in Story Setup.</li>"}
        </ol>
        ${[
          spineWidget("Overdue", "⚠", spine?.overdue),
          spineWidget("Pinned / this chapter", "📌", spine?.pinned),
          spineWidget("Due soon", "⏳", spine?.dueSoon),
          spineWidget("Recently resolved", "✓", spine?.recentlyResolved),
        ].join("")}
        ${threadEmpty ? `<p class="studio-empty"><strong>No spine threads</strong>Generate plot threads in Story Setup, then pin the ones this chapter should carry.</p>` : ""}
        ${interrupted ? `<p>Interrupted run ${escapeHtml(latestRun?.id || "")} is read-only until Resume.</p>` : ""}
      </aside>
      <div class="cd-gutter" data-gutter="left"></div>
      <section class="cd-pane cd-workbench" aria-busy="${generating}">
        <div class="cd-phases" role="tablist" aria-label="Chapter loop">
          ${(["plan", "write", "finalize"] as const).map((name) => `<button type="button" class="studio-btn" role="tab" aria-selected="${phase === name}" data-phase="${name}">${phaseLabel(name)}</button>`).join("")}
        </div>
        <div class="cd-sticky-primary">
          <div>
            <p class="cd-kicker">Next step</p>
            <div class="cd-action-group" role="group" aria-label="Primary chapter actions">
              <button type="button" class="studio-btn studio-btn-danger cd-stop" data-action="stop" ${generating && activeRunId ? "" : "hidden"} ${stopping ? "disabled" : ""}>${stopping ? "Stopping…" : "Stop"}</button>
              ${actionButton(primary.action || "commit-plan", primary.label || "Commit plan", primary.action === "commit-plan" && !focusedOption && workingBeats.length === 0, true)}
            </div>
          </div>
          <div class="cd-action-group">
            <button type="button" class="studio-btn cd-chrome-btn" data-chrome="evidence">${chrome.evidenceCollapsed ? "Show evidence" : "Hide evidence"}</button>
            <button type="button" class="studio-btn cd-chrome-btn" data-chrome="focus">${chrome.focusMode ? "Show panes" : "Focus prose"}</button>
          </div>
        </div>
        ${phase === "plan" ? `
          <div class="cd-action-group" role="group" aria-label="Plan generation">
            ${actionButton("generate-plan", "Generate beat candidates")}
            ${actionButton("commit-plan", "Commit plan", !focusedOption && workingBeats.length === 0)}
          </div>
          <div class="cd-beats" aria-label="Beat candidates">
            ${optionsList.map((opt, index) => `
              <article class="cd-beat ${index === focused ? "is-focused" : ""}" data-option-id="${escapeHtml(opt.id)}" data-focus-index="${index}">
                <strong>${escapeHtml(opt.title)}</strong>
                <p>${escapeHtml(opt.summary || "")}</p>
                <p class="cd-muted">${escapeHtml(opt.status || "active")}</p>
                <ol>${((opt.payload?.beats as Array<{ order?: number; instruction?: string }>) || []).map((beat) => `<li>${beat.order || ""}. ${escapeHtml(beat.instruction || "")}</li>`).join("")}</ol>
              </article>
            `).join("") || "<p class=\"studio-empty\"><strong>No beat candidates yet</strong>Generate 2–3 beat-sheet candidates, inspect one, edit working beats, then Commit plan.</p>"}
          </div>
          <h3>Working beats</h3>
          <div class="cd-beats" aria-label="Editable working beats">${beatEditors || "<p class=\"studio-empty\"><strong>No working beats yet</strong>Click a candidate above, or type beats here. Commit plan writes the authoritative revision.</p>"}</div>
          <details><summary>Previous runs</summary>${inspectCardList(runCards(snapshot?.planRuns), "No earlier runs", "Regenerate to keep prior candidates behind this list.")}</details>
        ` : ""}
        ${phase === "write" ? `
          <div class="cd-beats" aria-label="Committed beats">${beats.map((beat) => `<article class="cd-beat">${beat.order}. ${escapeHtml(beat.instruction)}</article>`).join("") || "<p class=\"studio-empty\"><strong>No committed beats</strong>Return to Plan and Commit plan before writing.</p>"}</div>
          <label for="cd-prose">Prose</label>
          <textarea id="cd-prose" class="cd-prose" aria-label="Chapter prose">${escapeHtml(workingProse)}</textarea>
          <div class="cd-action-group" role="group" aria-label="Draft generation">
            <button type="button" class="studio-btn studio-btn-danger cd-stop" data-action="stop" ${activeRunId ? "" : "disabled"}>${stopping ? "Stopping…" : "Stop"}</button>
            ${actionButton("write", "Write draft")}
            ${actionButton("save", "Save revision")}
          </div>
          <div class="cd-action-group" role="group" aria-label="Resume controls">
            ${actionButton("resume", "Resume interrupted", !interrupted)}
            ${actionButton("start-resume", "Start resumed run", !queuedResume)}
          </div>
          <div class="cd-beats" aria-label="Segments">${segments.map((segment) => `<article class="cd-beat">${segment.sequence}. ${escapeHtml(segment.beat_id)} <button type="button" class="studio-btn" data-replace-segment="${escapeHtml(segment.id)}" data-draft-id="${escapeHtml(latestDraft?.id || "")}">Replace segment</button></article>`).join("")}</div>
        ` : ""}
        ${phase === "finalize" ? `
          <p>L2 status: <span class="studio-pill" data-tone="${toneFromLabel(l2Status)}" aria-label="${escapeHtml(statusAriaLabel("L2 status", l2Status === "passed" ? "passed" : `${l2Status} (not passed)`))}"><span aria-hidden="true">${statusIcon(toneFromLabel(l2Status))}</span><span>${escapeHtml(l2Status === "passed" ? "passed" : `${l2Status} (not passed)`)}</span></span></p>
          <div class="cd-action-group" role="group" aria-label="Finalize actions">
            ${actionButton("l1", "Run L1")}
            ${actionButton("l2", "Run L2")}
            ${actionButton("approve", "Approve")}
            ${actionButton("settle", "Settle")}
            ${hasStaleAnalyzerProposal ? actionButton("dismiss-stale", "Dismiss stale analysis") : ""}
          </div>
          <div class="cd-action-group" role="group" aria-label="Chapter continuation">
            ${actionButton("reopen", "Reopen chapter")}
            ${actionButton("continue", "Continue")}
          </div>
          <label for="cd-prose">Prose</label>
          <textarea id="cd-prose" class="cd-prose" aria-label="Chapter prose">${escapeHtml(workingProse || (latestDraft as { prose?: string } | undefined)?.prose || "")}</textarea>
          <label>Actual summary<textarea id="cd-summary" class="cd-prose" style="min-height:120px">${escapeHtml(actualSummary)}</textarea></label>
          ${actionButton("summary", "Commit actual summary")}
          <div class="cd-beats">${proposals.map((p) => `
            <article class="cd-beat">
              <strong>${escapeHtml(p.kind)}</strong> — ${escapeHtml(p.decision)} (${escapeHtml(p.criticality || "")})
              <p>${escapeHtml(p.quoted_evidence || "No quoted evidence")}</p>
              <label>Edit payload<textarea data-edit-payload="${escapeHtml(p.id)}" class="cd-prose" style="min-height:80px">${escapeHtml(JSON.stringify((p as { payload?: unknown }).payload || {}, null, 2))}</textarea></label>
              <button type="button" class="studio-btn" data-decision="accepted" data-proposal="${escapeHtml(p.id)}">Accept</button>
              <button type="button" class="studio-btn" data-edit-accept="${escapeHtml(p.id)}">Edit and accept</button>
              <button type="button" class="studio-btn" data-decision="rejected" data-proposal="${escapeHtml(p.id)}">Reject</button>
              ${p.criticality === "deferrable" ? `<button type="button" class="studio-btn" data-decision="deferred" data-proposal="${escapeHtml(p.id)}">Defer</button>` : ""}
            </article>
          `).join("") || "<p class=\"studio-empty\"><strong>No settlement proposals</strong>Approve a draft, then Settle to inspect proposed canon changes.</p>"}</div>
          <h3>Add missing proposal</h3>
          <label>Kind <input id="cd-add-kind" value="character_state"></label>
          <label>Evidence <input id="cd-add-evidence"></label>
          <label>Payload JSON <textarea id="cd-add-payload" class="cd-prose" style="min-height:80px">{"entity_id":"","status":"alive"}</textarea></label>
          ${actionButton("add-proposal", "Add proposal")}
        ` : ""}
      </section>
      <div class="cd-gutter" data-gutter="right"></div>
      <aside class="cd-pane cd-evidence-pane" aria-label="Evidence">
        <div class="cd-tabs" role="tablist" aria-label="Evidence tabs">
          <button type="button" class="studio-btn" role="tab" aria-selected="${tab === "context"}" data-tab="context">Context</button>
          <button type="button" class="studio-btn" role="tab" aria-selected="${tab === "audit"}" data-tab="audit">Audit</button>
          <button type="button" class="studio-btn" role="tab" aria-selected="${tab === "canon"}" data-tab="canon">Canon</button>
          <button type="button" class="studio-btn" role="tab" aria-selected="${tab === "threads"}" data-tab="threads">Threads</button>
        </div>
        <div class="cd-evidence" role="tabpanel">${tab === "audit" ? auditPanel() : evidenceHtml()}</div>
      </aside>
    `;
  }

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const chromeAction = target.getAttribute("data-chrome");
    if (chromeAction === "evidence") {
      flushSaves();
      chrome = { ...chrome, evidenceCollapsed: !chrome.evidenceCollapsed, userPinnedEvidence: true };
      persistChrome();
      render();
      return;
    }
    if (chromeAction === "focus") {
      flushSaves();
      chrome = { ...chrome, focusMode: !chrome.focusMode };
      persistChrome();
      render();
      return;
    }
    const nextTab = target.getAttribute("data-tab") as EvidenceTab | null;
    if (nextTab) { flushSaves(); tab = nextTab; render(); return; }
    const nextPhase = target.getAttribute("data-phase") as LoopPhase | null;
    if (nextPhase) { flushSaves(); phase = nextPhase; phaseTouched = true; render(); return; }
    const optionId = target.closest("[data-option-id]")?.getAttribute("data-option-id");
    if (optionId && !target.getAttribute("data-action") && !target.getAttribute("data-pin-thread")) {
      focused = planOptions().findIndex((opt) => opt.id === optionId);
      const selectedOption = planOptions()[focused];
      const payload = selectedOption?.payload as (Record<string, unknown> & { beats?: BeatRow[]; active_plot_thread_ids?: string[] }) | undefined;
      if (payload) {
        hasLocalPlan = true;
        workingPlanFields = { ...payload };
        workingPlanSourceOptionId = selectedOption?.id || optionId;
      }
      if (payload?.beats?.length) {
        workingBeats = payload.beats.map((beat, index) => ({
          id: beat.id || `beat-${index + 1}`,
          order: beat.order || index + 1,
          instruction: beat.instruction || "",
          expected_characters: beat.expected_characters || [],
          target_words: beat.target_words || 500,
        }));
        if (payload.active_plot_thread_ids) pinnedThreadIds = payload.active_plot_thread_ids;
      }
      if (payload) planSaver.schedule(workingPlanPayload());
      render();
      return;
    }
    const action = target.getAttribute("data-action");
    const endBusy = () => { generating = false; busyAction = ""; };
    const runBusy = (name: string, work: Promise<unknown>, after?: () => void): void => {
      generating = true;
      busyAction = name;
      error = "";
      render();
      work.then(() => {
        endBusy();
        if (name === "generate-plan" || name === "write" || name === "start-resume" || name === "replace-segment" || name === "l2" || name === "repair" || name === "settle") activeRunId = "";
        after?.();
        return load();
      }).catch((err: Error) => {
        endBusy();
        if (name === "generate-plan" || name === "write" || name === "start-resume" || name === "replace-segment" || name === "l2" || name === "repair" || name === "settle") activeRunId = "";
        error = err.message;
        render();
      });
    };
    if (action === "generate-plan" && chapterId) {
      activeRunId = newRunId();
      runBusy("generate-plan", post(`${api}/chapters/${chapterId}/desk/plan`, generationBody({ runId: activeRunId })), () => { focused = 0; });
    }
    if (action === "commit-plan") {
      runBusy("commit-plan", flushSavesStrict().then(() => persistWorkingPlan()).then(() => post(`${api}/chapters/${chapterId}/plan/commit`, {
        ...(workingPlanSourceOptionId ? { optionId: workingPlanSourceOptionId } : {}),
      })), () => { phase = "write"; phaseTouched = true; });
    }
    if (action === "stop") {
      if (activeRunId) {
        stopping = true;
        busyAction = "stop";
        render();
        void fetch(`${api}/runs/${activeRunId}/stop`, { method: "POST" })
          .then(() => { stopping = false; return load(); })
          .catch((err: Error) => { stopping = false; error = err.message; render(); });
      }
    }
    if (action === "write" && chapterId) {
      activeRunId = newRunId();
      runBusy("write", post(`${api}/chapters/${chapterId}/desk/write`, generationBody({ runId: activeRunId })), () => { activeRunId = ""; phase = "finalize"; phaseTouched = true; });
    }
    if (action === "save" && chapterId) {
      const prose = (root.querySelector("#cd-prose") as HTMLTextAreaElement | null)?.value || "";
      runBusy("save", post(`${api}/chapters/${chapterId}/draft-revisions`, { prose }));
    }
    if (action === "resume") {
      const latestRun = snapshot?.latestRun as { id?: string } | undefined;
      if (latestRun?.id) runBusy("resume", post(`${api}/runs/${latestRun.id}/resume`, generationBody()));
    }
    if (action === "start-resume" && chapterId) {
      const latestRun = snapshot?.latestRun as { id?: string } | undefined;
      if (latestRun?.id) {
        activeRunId = latestRun.id;
        runBusy("start-resume", post(`${api}/chapters/${chapterId}/desk/write`, generationBody({ runId: latestRun.id })));
      }
    }
    if (action === "l1") {
      const draft = snapshot?.latestDraft as { id?: string } | undefined;
      if (draft?.id) runBusy("l1", post(`${api}/chapters/${chapterId}/audits/l1`, { draftId: draft.id }));
    }
    if (action === "l2") {
      const draft = snapshot?.latestDraft as { id?: string } | undefined;
      if (draft?.id) {
        activeRunId = newRunId();
        runBusy("l2", post(`${api}/drafts/${draft.id}/audits/l2`, generationBody({ runId: activeRunId })));
      }
    }
    if (action === "reopen") {
      runBusy("reopen", post(`${api}/chapters/${chapterId}/reopen`));
    }
    if (action === "reconcile") {
      runBusy("reconcile", post(`${api}/projects/${projectId}/continuity/reconcile`, {}));
    }
    if (action === "add-proposal") {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse((root.querySelector("#cd-add-payload") as HTMLTextAreaElement | null)?.value || "{}") as Record<string, unknown>;
      } catch {
        error = "Proposal payload must be JSON";
        render();
        return;
      }
      const kind = (root.querySelector("#cd-add-kind") as HTMLInputElement | null)?.value || "character_state";
      const evidence = (root.querySelector("#cd-add-evidence") as HTMLInputElement | null)?.value || "";
      runBusy("add-proposal", post(`${api}/chapters/${chapterId}/settlement/manual-proposal`, {
        kind,
        payload,
        quoted_evidence: evidence,
        criticality: "continuity_critical",
      }));
    }
    if (action === "approve") {
      const draft = snapshot?.latestDraft as { id?: string } | undefined;
      const waiverIds = ((snapshot?.findings as FindingView[] | undefined) || []).flatMap((finding) => (finding.waivers || []).map((w) => w.id));
      if (draft?.id) runBusy("approve", post(`${api}/drafts/${draft.id}/approve`, { expectedRevision: draft.id, waiverIds }));
    }
    if (action === "settle") {
      const draft = snapshot?.latestDraft as { id?: string } | undefined;
      activeRunId = newRunId();
      runBusy("settle", post(`${api}/chapters/${chapterId}/settlement`, generationBody({ draftId: draft?.id, runId: activeRunId })));
    }
    if (action === "dismiss-stale") {
      runBusy("dismiss-stale", post(`${api}/chapters/${chapterId}/settlement/dismiss-stale`, {}));
    }
    if (action === "summary") {
      const summary = ((root.querySelector("#cd-summary") as HTMLTextAreaElement | null)?.value || actualSummary).trim();
      if (!summary) {
        error = "Actual summary is required";
        render();
        return;
      }
      actualSummary = summary;
      runBusy("summary", post(`${api}/chapters/${chapterId}/settlement/manual-summary`, { actual_summary: summary }));
    }
    if (action === "continue") {
      generating = true;
      busyAction = "continue";
      error = "";
      render();
      flushSavesStrict().then(() => post(`${api}/chapters/${chapterId}/continue`, generationBody())).then((next) => {
        const nextId = String((next as { id?: string }).id || "");
        if (nextId) location.href = `/chapter-desk?projectId=${encodeURIComponent(projectId)}&chapterId=${encodeURIComponent(nextId)}`;
        else { endBusy(); return load(); }
      }).catch((err: Error) => { endBusy(); error = err.message; render(); });
    }
    const decision = target.getAttribute("data-decision");
    const proposal = target.getAttribute("data-proposal");
    if (decision && proposal) {
      const note = decision === "rejected" ? window.prompt("Decision note (required for evidenced critical rejects)") || "Retain prior state" : undefined;
      runBusy("decision", post(`${api}/settlement-proposals/${proposal}/decision`, { decision, decision_note: note }));
    }
    const editAccept = target.getAttribute("data-edit-accept");
    if (editAccept) {
      const raw = (root.querySelector(`[data-edit-payload="${editAccept}"]`) as HTMLTextAreaElement | null)?.value || "{}";
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        error = "Edited payload must be JSON";
        render();
        return;
      }
      runBusy("edit-accept", post(`${api}/settlement-proposals/${editAccept}/decision`, { decision: "accepted", payload }));
    }
    const pinId = target.getAttribute("data-pin-thread");
    if (pinId) {
      hasLocalPlan = true;
      if (!pinnedThreadIds.includes(pinId)) pinnedThreadIds = [...pinnedThreadIds, pinId];
      planSaver.schedule(workingPlanPayload());
      void planSaver.flush();
    }
    const replaceId = target.getAttribute("data-replace-segment");
    const draftId = target.getAttribute("data-draft-id");
    if (replaceId && draftId) {
      activeRunId = newRunId();
      runBusy("replace-segment", post(`${api}/drafts/${draftId}/segments/${replaceId}/replace`, generationBody({ instruction: "Rewrite only this beat.", runId: activeRunId })));
    }
    const waiverId = target.getAttribute("data-waiver");
    if (waiverId) {
      const rationale = window.prompt("Waiver rationale (required)") || "";
      if (rationale.trim()) runBusy("waiver", post(`${api}/findings/${waiverId}/waiver`, { rationale: rationale.trim() }));
    }
    const repairId = target.getAttribute("data-repair");
    if (repairId) {
      activeRunId = newRunId();
      runBusy("repair", post(`${api}/findings/${repairId}/repair`, generationBody({ runId: activeRunId })));
    }
    const span = target.closest("[data-finding-id]")?.getAttribute("data-span");
    if (span && !target.getAttribute("data-waiver") && !target.getAttribute("data-repair")) {
      if (phase !== "write" && phase !== "finalize") {
        phase = "write";
        phaseTouched = true;
        render();
      }
      const prose = root.querySelector("#cd-prose") as HTMLTextAreaElement | null;
      if (prose && span) {
        const index = prose.value.indexOf(span);
        if (index >= 0) {
          prose.focus();
          prose.setSelectionRange(index, index + span.length);
          prose.scrollIntoView({ block: "center" });
        }
      }
    }
  };

  const onInput = (event: Event) => {
    const target = event.target as HTMLElement;
    if (target.id === "cd-prose") {
      workingProse = (target as HTMLTextAreaElement).value;
      proseRevision += 1;
      saveStatus = "dirty";
      paintSaveStatus();
      proseSaver.schedule(workingProse);
      return;
    }
    if (target.id === "cd-summary") {
      actualSummary = (target as HTMLTextAreaElement).value;
      return;
    }
    const beatIndex = Number(target.getAttribute("data-beat-index"));
    const field = target.getAttribute("data-beat-field");
    if (Number.isInteger(beatIndex) && field && workingBeats[beatIndex]) {
      hasLocalPlan = true;
      const value = (target as HTMLInputElement | HTMLTextAreaElement).value;
      if (field === "instruction") workingBeats[beatIndex]!.instruction = value;
      if (field === "expected_characters") workingBeats[beatIndex]!.expected_characters = value.split(",").map((part) => part.trim()).filter(Boolean);
      if (field === "target_words") workingBeats[beatIndex]!.target_words = Number(value) || 500;
      saveStatus = "dirty";
      paintSaveStatus();
      planSaver.schedule(workingPlanPayload());
    }
  };

  const onChange = (event: Event) => {
    const input = event.target as HTMLInputElement;
    if (!input.matches("[data-restore-db]") || !input.files?.[0]) return;
    const file = input.files[0];
    void file.arrayBuffer().then((buffer) => fetch(`${api}/studio/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: buffer,
    })).then(async (res) => {
      const jsonRes = await res.json() as { success?: boolean; error?: string; message?: string };
      if (!res.ok || jsonRes.success === false) throw new Error(jsonRes.error || "Restore failed");
      window.location.reload();
    }).catch((err: Error) => {
      error = err.message;
      render();
    });
  };

  const onKey = (event: KeyboardEvent) => {
    const list = planOptions();
    handleWorkflowKey(event, {
      generating,
      generationHasFocus: Boolean((event.target as HTMLElement | null)?.closest?.(".cd-workbench")),
      stop: () => root.querySelector<HTMLButtonElement>("[data-action=stop]")?.click(),
      regenerate: () => {
        if (phase === "plan") root.querySelector<HTMLButtonElement>("[data-action=generate-plan]")?.click();
        else root.querySelector<HTMLButtonElement>("[data-action=write]")?.click();
      },
      commitFocused: () => root.querySelector<HTMLButtonElement>("[data-action=commit-plan]")?.click(),
      focusNextCandidate: () => { focused = Math.min(list.length - 1, focused + 1); render(); },
      focusPreviousCandidate: () => { focused = Math.max(0, focused - 1); render(); },
      focusCandidateAt: (index) => { focused = Math.max(0, Math.min(list.length - 1, index)); render(); },
      advanceLoop: () => {
        phase = phase === "plan" ? "write" : phase === "write" ? "finalize" : "plan";
        phaseTouched = true;
        render();
      },
      closeOverlay: () => document.querySelector(".studio-overlay")?.remove(),
    });
  };

  const onPointer = (event: PointerEvent) => {
    const gutter = (event.target as HTMLElement).getAttribute("data-gutter");
    if (!gutter) return;
    const startX = event.clientX;
    const startLeft = Number.parseInt(getComputedStyle(root).getPropertyValue("--cd-left") || "220", 10);
    const startRight = Number.parseInt(getComputedStyle(root).getPropertyValue("--cd-right") || "280", 10);
    const move = (next: PointerEvent) => {
      const delta = next.clientX - startX;
      if (gutter === "left") root.style.setProperty("--cd-left", `${Math.max(160, startLeft + delta)}px`);
      else root.style.setProperty("--cd-right", `${Math.max(200, startRight - delta)}px`);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      localStorage.setItem(layoutKey, JSON.stringify({
        left: Number.parseInt(getComputedStyle(root).getPropertyValue("--cd-left"), 10),
        right: Number.parseInt(getComputedStyle(root).getPropertyValue("--cd-right"), 10),
      }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onResize = () => {
    if (chrome.userPinnedEvidence) return;
    const next = loadDeskChrome(localStorage, window.innerWidth);
    if (next.evidenceCollapsed === chrome.evidenceCollapsed) return;
    chrome = { ...chrome, evidenceCollapsed: next.evidenceCollapsed };
    persistChrome();
  };

  root.addEventListener("click", onClick);
  root.addEventListener("input", onInput);
  root.addEventListener("change", onChange);
  root.addEventListener("pointerdown", onPointer);
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);
  void load();
  return {
    destroy() {
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      root.removeEventListener("change", onChange);
      root.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      flushSaves();
      root.remove();
    },
  };
}
