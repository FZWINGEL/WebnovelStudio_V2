import { handleWorkflowKey } from "../workflowKeyboard.js";
import { toGenerationRequestBody } from "../studio/studioModelSelection.js";
import { statusAriaLabel, statusIcon, toneFromLabel } from "../studio/statusDisplay.js";
import { runCards } from "../studio/inspectCards.js";
import type { ModelPickerSelection } from "../modelPicker/modelPickerState.js";
import { payloadFields, type ComparisonRow, type MergePreview } from "./optionDisplay.js";
import type { SetupChecklist } from "../../core/story/setup-checklist.js";

export interface StorySetupOptions {
  apiBaseUrl?: string;
  projectId?: string;
  getSelection?: () => ModelPickerSelection;
}

const STAGES = [
  ["premise", "Premise", "bible/generate", null],
  ["character", "Characters", "canon/generate-characters", null],
  ["world_rule", "World", "canon/generate-world", null],
  ["term", "Terms", "termbase/extract", "extract"],
  ["outline", "Arcs", "arcs/generate", null],
  ["plot_thread", "Plot threads", "threads/generate", null],
] as const;

type OptionCard = { id: string; title: string; summary?: string | null; status?: string | null; payload?: Record<string, unknown> };

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function createStorySetup(container: HTMLElement, options: StorySetupOptions = {}): { destroy: () => void } {
  const api = options.apiBaseUrl || "/api";
  const projectId = options.projectId || "";
  const root = document.createElement("div");
  root.className = "ss-root";
  container.appendChild(root);
  let focused = 0;
  let selected = new Set<string>();
  let error = "";
  let generating = false;
  let generatingStage = "";
  let editing: { id: string; text: string } | null = null;
  let boards: Array<{ stage: string; label: string; latest: OptionCard[]; runs: unknown[] }> = [];
  let comparison: ComparisonRow[] | null = null;
  let mergePreview: MergePreview | null = null;
  let checklist: SetupChecklist | null = null;

  async function load(): Promise<void> {
    if (!projectId) {
      root.innerHTML = "<p class=\"studio-empty\"><strong>No project selected</strong>Pick a project from the rail to open Story Setup boards.</p>";
      return;
    }
    boards = await Promise.all(STAGES.map(async ([stage, label]) => {
      const [latest, runs] = await Promise.all([
        fetch(`${api}/projects/${projectId}/options?stage=${stage}`).then((r) => r.json()),
        fetch(`${api}/projects/${projectId}/options/runs?stage=${stage}`).then((r) => r.json()),
      ]);
      return { stage, label, latest: (latest.data || []) as OptionCard[], runs: runs.data || [] };
    }));
    const checklistRes = await fetch(`${api}/projects/${projectId}/setup-checklist`).then((r) => r.json()) as { data?: SetupChecklist };
    checklist = checklistRes.data || null;
    render();
    await refreshComparison();
  }

  async function refreshComparison(): Promise<void> {
    const ids = [...selected];
    if (ids.length !== 2) {
      comparison = null;
      render();
      return;
    }
    const res = await fetch(`${api}/projects/${projectId}/options/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leftId: ids[0], rightId: ids[1] }),
    });
    const json = await res.json() as { data?: ComparisonRow[]; success?: boolean; error?: string };
    if (!res.ok || json.success === false) {
      error = json.error || "Compare failed";
      comparison = null;
    } else {
      comparison = json.data || [];
    }
    render();
  }

  function render(): void {
    const titles = new Map(boards.flatMap((board) => board.latest.map((opt) => [opt.id, opt.title] as const)));
    const headerHtml = `
      <section class="ss-board">
        <h1>Story Setup</h1>
        <p class="ss-muted">Generate candidates, inspect or edit them, then Commit. Regenerating never deletes earlier rows. Characters can be committed independently from the same batch.</p>
        ${error ? `<p class="ss-error">${escapeHtml(error)}</p>` : ""}
        ${generating ? `<p class="ss-status" role="status" aria-live="polite" aria-label="${escapeHtml(statusAriaLabel("Generation status", "Generating"))}">Generating…</p>` : ""}
        <ul class="ss-checklist" aria-label="Setup checklist">
          ${(checklist?.items || []).map((item) => {
            const tone = item.done ? "ok" : "pending";
            return `<li data-done="${item.done}"><span class="studio-pill" data-tone="${tone}" aria-label="${escapeHtml(statusAriaLabel(item.label, item.done ? "done" : "not done"))}"><span aria-hidden="true">${item.done ? "✓" : "○"}</span><span>${escapeHtml(item.label)}${item.applicable ? "" : " (n/a)"}</span></span></li>`;
          }).join("")}
        </ul>
        ${checklist && !checklist.ready ? `<p class="ss-error">Early Chapter Desk is allowed. Warnings: ${escapeHtml(checklist.warnings.join("; "))}</p>` : ""}
        ${checklist && !checklist.items.find((item) => item.id === "terminology")?.done ? `<button type="button" data-mark-terms="true">Mark terminology reviewed</button>` : ""}
        <p><a href="/chapter-desk?projectId=${escapeHtml(projectId)}">Enter Chapter Desk early</a> — warnings stay visible instead of blocking.</p>
        ${comparison ? `
          <div class="ss-compare">
            <h2>Field comparison</h2>
            <table>
              <thead><tr><th>Field</th><th>Left</th><th>Right</th></tr></thead>
              <tbody>${comparison.map((row) => `<tr class="${row.equal ? "is-equal" : "is-diff"}"><th>${escapeHtml(row.field)}</th><td>${escapeHtml(typeof row.left === "string" ? row.left : JSON.stringify(row.left))}</td><td>${escapeHtml(typeof row.right === "string" ? row.right : JSON.stringify(row.right))}</td></tr>`).join("")}</tbody>
            </table>
          </div>
        ` : ""}
        ${mergePreview ? `
          <div class="ss-compare">
            <h2>Merge preview</h2>
            <p class="ss-muted">Each field shows which parent contributed it. Confirm to save a new candidate; nothing becomes canon until Commit.</p>
            <dl class="ss-fields">${payloadFields(mergePreview.merged).map((field) => {
              const parentId = mergePreview?.contributedBy[field.field];
              const parentTitle = parentId ? titles.get(parentId) || parentId : "";
              return `<div class="ss-field"><dt>${escapeHtml(field.field)}</dt><dd>${escapeHtml(field.value)} <span class="ss-muted">← ${escapeHtml(parentTitle)}</span></dd></div>`;
            }).join("")}</dl>
            <button type="button" data-merge-confirm="true" ${generating ? "disabled" : ""}>Confirm merge</button>
            <button type="button" data-merge-cancel="true">Cancel preview</button>
          </div>
        ` : ""}
      </section>
    `;
    root.innerHTML = headerHtml + boards.map((board) => `
      <section class="ss-board" data-stage="${board.stage}">
        <div class="ss-board-head">
          <h2>${board.label}</h2>
          <div class="ss-board-actions" role="group" aria-label="${board.label} actions">
            <button type="button" class="ss-primary" data-regen="${board.stage}" ${generating ? "disabled" : ""} aria-busy="${generating && generatingStage === board.stage}">${generating && generatingStage === board.stage ? "Generating…" : board.latest.length ? "Regenerate" : "Generate candidates"}</button>
            <button type="button" data-merge="${board.stage}" ${generating ? "disabled" : ""}>Merge selected</button>
          </div>
        </div>
        <div class="ss-options">
          ${board.latest.map((opt, index) => `
            <article class="ss-card" data-option-id="${opt.id}" data-focus="${index === focused ? "true" : "false"}">
              <label><input type="checkbox" data-select="${opt.id}" ${selected.has(opt.id) ? "checked" : ""}/> Compare</label>
              <strong>${escapeHtml(opt.title)}</strong>
              <p>${escapeHtml(opt.summary || "")}</p>
              <p><span class="studio-pill" data-tone="${toneFromLabel(opt.status || "active")}" aria-label="${escapeHtml(statusAriaLabel("Option status", opt.status || "active"))}"><span aria-hidden="true">${statusIcon(toneFromLabel(opt.status || "active"))}</span><span>${escapeHtml(opt.status || "active")}</span></span></p>
              ${editing?.id === opt.id ? `<textarea data-edit-payload="${opt.id}">${escapeHtml(editing.text)}</textarea>` : `<dl class="ss-fields">${payloadFields(opt.payload).map((field) => `<div class="ss-field"><dt>${escapeHtml(field.field)}</dt><dd>${escapeHtml(field.value)}</dd></div>`).join("")}</dl>`}
              <button type="button" class="ss-primary" data-commit="${opt.id}" ${generating ? "disabled" : ""}>${generating && generatingStage === "commit" ? "Saving" : "Commit"}</button>
              <button type="button" data-edit="${opt.id}" ${generating ? "disabled" : ""}>${editing?.id === opt.id ? "Save edit" : "Edit"}</button>
            </article>
          `).join("") || `<p class="studio-empty"><strong>No ${escapeHtml(board.label.toLowerCase())} candidates yet</strong>Generate a board, inspect the fields, then Commit the ones that become canon.</p>`}
        </div>
        <details><summary>Previous runs</summary>${runCards(board.runs).map((card) => `<article class="ss-card"><strong>${escapeHtml(card.title)}</strong><p class="ss-muted">${escapeHtml(card.meta)}</p><p>${escapeHtml(card.detail)}</p></article>`).join("") || "<p class=\"studio-empty\">No earlier runs. Regenerate keeps prior candidates here.</p>"}</details>
      </section>
    `).join("");
  }

  async function post(url: string, body: unknown): Promise<void> {
    const payload = {
      ...toGenerationRequestBody(options.getSelection?.()),
      ...(typeof body === "object" && body ? body as Record<string, unknown> : {}),
    };
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const json = await res.json() as { success?: boolean; error?: string };
    if (!res.ok || json.success === false) throw new Error(json.error || url);
  }

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const selectId = (target as HTMLInputElement).getAttribute?.("data-select");
    if (selectId && target instanceof HTMLInputElement) {
      if (target.checked) selected.add(selectId);
      else selected.delete(selectId);
      mergePreview = null;
      void refreshComparison();
      return;
    }
    if (target.getAttribute("data-mark-terms")) {
      void post(`${api}/projects/${projectId}/setup-checklist/terminology`, {}).then(() => load()).catch((err: Error) => { error = err.message; render(); });
      return;
    }
    const regen = target.getAttribute("data-regen");
    const mergeStage = target.getAttribute("data-merge");
    const editId = target.getAttribute("data-edit");
    const commitId = target.getAttribute("data-commit");
    if (commitId) {
      generating = true;
      generatingStage = "commit";
      error = "";
      render();
      void post(`${api}/projects/${projectId}/options/commit`, { optionId: commitId })
        .then(() => { generating = false; generatingStage = ""; return load(); })
        .catch((err: Error) => { generating = false; generatingStage = ""; error = err.message; render(); });
    }
    if (editId) {
      if (editing?.id === editId) {
        let payload: Record<string, unknown> = {};
        try { payload = JSON.parse(editing.text) as Record<string, unknown>; } catch { error = "Edited payload must be JSON"; render(); return; }
        void post(`${api}/projects/${projectId}/options/edit`, { parentId: editId, payload }).then(() => { editing = null; return load(); }).catch((err: Error) => { error = err.message; render(); });
      } else {
        const card = boards.flatMap((b) => b.latest).find((opt) => opt.id === editId);
        editing = { id: editId, text: JSON.stringify(card?.payload || {}, null, 2) };
        render();
      }
    }
    if (target.getAttribute("data-merge-cancel")) {
      mergePreview = null;
      render();
      return;
    }
    if (target.getAttribute("data-merge-confirm")) {
      const ids = [...selected];
      generating = true;
      generatingStage = "merge";
      error = "";
      render();
      void post(`${api}/projects/${projectId}/options/merge`, { optionIds: ids })
        .then(() => { generating = false; generatingStage = ""; selected.clear(); mergePreview = null; comparison = null; return load(); })
        .catch((err: Error) => { generating = false; generatingStage = ""; error = err.message; render(); });
      return;
    }
    if (mergeStage) {
      const ids = [...selected];
      if (ids.length < 2) { error = "Select 2+ cards to merge"; render(); return; }
      void fetch(`${api}/projects/${projectId}/options/merge-preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionIds: ids }),
      }).then(async (res) => {
        const json = await res.json() as { data?: MergePreview; success?: boolean; error?: string };
        if (!res.ok || json.success === false) throw new Error(json.error || "Merge preview failed");
        mergePreview = json.data || null;
        error = "";
        render();
      }).catch((err: Error) => { error = err.message; render(); });
    }
    if (regen) {
      const row = STAGES.find((stage) => stage[0] === regen);
      if (!row) return;
      const body = row[3] === "extract"
        ? { text: "Qi, Dantian, Foundation Establishment, Azure Cloud Sect" }
        : {};
      generating = true;
      generatingStage = regen;
      error = "";
      render();
      void post(`${api}/projects/${projectId}/${row[2]}`, body)
        .then(() => { generating = false; generatingStage = ""; return load(); })
        .catch((err: Error) => { generating = false; generatingStage = ""; error = err.message; render(); });
    }
  };

  const onInput = (event: Event) => {
    const target = event.target as HTMLTextAreaElement;
    const id = target.getAttribute("data-edit-payload");
    if (id && editing) editing = { id, text: target.value };
  };

  const onKey = (event: KeyboardEvent) => {
    const cards = boards.flatMap((b) => b.latest);
    handleWorkflowKey(event, {
      focusNextCandidate: () => { focused = Math.min(cards.length - 1, focused + 1); render(); },
      focusPreviousCandidate: () => { focused = Math.max(0, focused - 1); render(); },
      focusCandidateAt: (index) => { focused = index; render(); },
      commitFocused: () => {
        const id = cards[focused]?.id;
        if (id) void post(`${api}/projects/${projectId}/options/commit`, { optionId: id }).then(load);
      },
      regenerate: () => root.querySelector<HTMLButtonElement>("[data-regen]")?.click(),
    });
  };

  root.addEventListener("click", onClick);
  root.addEventListener("input", onInput);
  window.addEventListener("keydown", onKey);
  void load();
  return {
    destroy() {
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      window.removeEventListener("keydown", onKey);
      root.remove();
    },
  };
}
