import { statusAriaLabel, statusIcon, toneFromLabel } from "../studio/statusDisplay.js";

export interface ReviewLedgerOptions {
  apiBaseUrl?: string;
  projectId?: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function pill(text: string, kind: string): string {
  const tone = toneFromLabel(text);
  return `<span class="studio-pill" data-tone="${tone}" aria-label="${escapeHtml(statusAriaLabel(kind, text))}"><span aria-hidden="true">${statusIcon(tone)}</span><span>${escapeHtml(text)}</span></span>`;
}

function l2Label(status: string): string {
  if (status === "passed") return "passed";
  if (status === "issues_found") return "issues_found";
  if (status === "not_run" || status === "unavailable" || status === "failed") return `${status} (not passed)`;
  return status || "not_run (not passed)";
}

export function createReviewLedger(container: HTMLElement, options: ReviewLedgerOptions = {}): { destroy: () => void } {
  const root = document.createElement("div");
  root.className = "rl-root";
  container.appendChild(root);
  const api = options.apiBaseUrl || "/api";

  async function load(): Promise<void> {
    if (!options.projectId) {
      root.innerHTML = "<p class=\"studio-empty\"><strong>No project selected</strong>Pick a project from the rail to open the Review Ledger.</p>";
      return;
    }
    const json = await fetch(`${api}/projects/${options.projectId}/review-ledger`).then((r) => r.json()) as {
      data: {
        continuityDirtyFromChapter?: number | null;
        continuity?: { dirtyFromChapter?: number | null } | null;
        proposals: Array<{ id: string; kind: string; decision: string; quoted_evidence?: string | null; deferrable?: boolean; chapter_number?: number; criticality?: string }>;
        qualityDebt: Array<{ message: string; rationale: string; severity: string }>;
        l2?: Array<{ chapter_number: number; status: string; summary?: string | null; error?: string | null }>;
        runs: Array<{ id: string; status: string; stage: string; error?: string | null; resumed_from_run_id?: string | null }>;
      };
    };
    const ledger = json.data;
    const dirtyFromChapter = ledger.continuityDirtyFromChapter ?? ledger.continuity?.dirtyFromChapter ?? null;
    root.innerHTML = `
      <section class="rl-section">
        <h1>Review Ledger</h1>
        <p class="rl-muted">Deferrable proposals and quality debt. Continuity-critical items stay on the Chapter Desk before Continue.</p>
        ${dirtyFromChapter != null ? `<p class="cd-continuity-warning">Continuity is at risk from chapter ${dirtyFromChapter}. <button type="button" class="studio-btn" data-reconcile>Reconcile continuity</button></p>` : ""}
        <h2>Proposals</h2>
        ${(ledger.proposals || []).map((p) => `
          <article class="rl-item">
            <strong>${escapeHtml(p.kind)}</strong> ${pill(p.decision, "Proposal decision")}
            ${p.deferrable ? pill("deferrable", "Proposal") : ""}
            <p class="rl-muted">Chapter ${p.chapter_number ?? "?"} · ${escapeHtml(p.criticality || "")}</p>
            <p class="rl-muted">${escapeHtml(p.quoted_evidence || "No quoted evidence")}</p>
            ${p.deferrable ? `<button type="button" data-accept="${p.id}">Accept</button><button type="button" data-defer="${p.id}">Defer</button>` : "<p class=\"rl-muted\">Decide continuity-critical items on the Desk.</p>"}
          </article>
        `).join("") || "<p class=\"studio-empty\"><strong>No proposals yet</strong>Settle a chapter from the Desk to inspect deferred or pending canon changes here.</p>"}
      </section>
      <section class="rl-section">
        <h2>Quality debt</h2>
        ${(ledger.qualityDebt || []).map((d) => `<article class="rl-item">${pill(d.severity, "Quality debt")} ${escapeHtml(d.message)}<p class="rl-muted">${escapeHtml(d.rationale)}</p></article>`).join("") || "<p class=\"studio-empty\"><strong>No waived debt</strong>Record an L1 waiver on the Desk if you intentionally keep a finding.</p>"}
      </section>
      <section class="rl-section">
        <h2>L2</h2>
        ${(ledger.l2 || []).map((row) => `<article class="rl-item">Chapter ${row.chapter_number}: ${pill(l2Label(row.status), "L2 status")}<p class="rl-muted">${escapeHtml(row.summary || row.error || "")}</p></article>`).join("") || "<p class=\"studio-empty\"><strong>L2 not_run (not passed)</strong>Run L2 from Finalize after a complete draft.</p>"}
      </section>
      <section class="rl-section">
        <h2>Run history</h2>
        ${(ledger.runs || []).map((run) => `
          <article class="rl-item">
            ${escapeHtml(run.stage)} ${pill(run.status, "Generation status")}
            <span class="rl-muted">${escapeHtml(run.id)}</span>
            ${run.resumed_from_run_id ? `<p class="rl-muted">Linked from ${escapeHtml(run.resumed_from_run_id)}</p>` : ""}
            ${run.status === "interrupted" ? run.stage === "draft" ? "<p>Read-only until Resume on the Chapter Desk. Resume does not auto-start.</p>" : "<p>Interrupted. Retry this action from its chapter or setup screen.</p>" : ""}
          </article>
        `).join("") || "<p class=\"studio-empty\"><strong>No runs yet</strong>Generate a plan or draft on the Desk to start a history row.</p>"}
      </section>
    `;
  }

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const accept = target.getAttribute("data-accept");
    const defer = target.getAttribute("data-defer");
    if (target.hasAttribute("data-reconcile")) {
      void fetch(`${api}/projects/${options.projectId}/continuity/reconcile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).then(async (res) => {
        if (!res.ok) throw new Error("Continuity reconciliation is not yet allowed");
        await load();
      }).catch((err: Error) => {
        const message = document.createElement("p");
        message.className = "rl-error";
        message.textContent = err.message;
        root.prepend(message);
      });
      return;
    }
    if (accept) {
      void fetch(`${api}/settlement-proposals/${accept}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "accepted" }),
      }).then(() => load());
    }
    if (defer) {
      void fetch(`${api}/settlement-proposals/${defer}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "deferred" }),
      }).then(() => load());
    }
  };
  root.addEventListener("click", onClick);
  void load();
  return {
    destroy() {
      root.removeEventListener("click", onClick);
      root.remove();
    },
  };
}
