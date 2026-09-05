import React, { useEffect, useState } from "react";
import { statusAriaLabel, statusIcon, toneFromLabel } from "../studio/statusDisplay.js";

function Pill({ text, kind }: { text: string; kind: string }): React.ReactElement {
  const tone = toneFromLabel(text);
  return (
    <span className="studio-pill" data-tone={tone} aria-label={statusAriaLabel(kind, text)}>
      <span aria-hidden="true">{statusIcon(tone)}</span>
      <span>{text}</span>
    </span>
  );
}

function l2Label(status: string): string {
  if (status === "passed") return "passed";
  return `${status || "not_run"} (not passed)`;
}

export function ReviewLedger(props: { apiBaseUrl?: string; projectId?: string }): React.ReactElement {
  const [ledger, setLedger] = useState<{
    continuityDirtyFromChapter?: number | null;
    continuity?: { dirtyFromChapter?: number | null } | null;
    proposals: Array<{ id: string; kind: string; decision: string; quoted_evidence?: string; deferrable?: boolean }>;
    qualityDebt: Array<{ message: string; rationale: string; severity: string }>;
    l2?: Array<{ chapter_number: number; status: string }>;
    runs: Array<{ id: string; status: string; stage: string }>;
  }>({ proposals: [], qualityDebt: [], runs: [] });

  const load = () => {
    if (!props.projectId) return;
    void fetch(`${props.apiBaseUrl || "/api"}/projects/${props.projectId}/review-ledger`)
      .then((r) => r.json())
      .then((json: { data: typeof ledger }) => setLedger(json.data));
  };

  useEffect(() => { load(); }, [props.apiBaseUrl, props.projectId]);

  const dirtyFromChapter = ledger.continuityDirtyFromChapter ?? ledger.continuity?.dirtyFromChapter ?? null;
  const api = props.apiBaseUrl || "/api";

  return (
    <div className="rl-root">
      <h1>Review Ledger</h1>
      <p className="rl-muted">Deferrable proposals and quality debt. Continuity-critical items stay on the Chapter Desk before Continue.</p>
      {dirtyFromChapter != null ? <p className="cd-continuity-warning">Continuity is at risk from chapter {dirtyFromChapter}. <button type="button" className="studio-btn" onClick={() => fetch(`${api}/projects/${props.projectId}/continuity/reconcile`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }).then(load)}>Reconcile continuity</button></p> : null}
      <section className="rl-section">
        <h2>Proposals</h2>
        {ledger.proposals.length ? ledger.proposals.map((p) => (
          <article className="rl-item" key={p.id}>
            <strong>{p.kind}</strong> <Pill text={p.decision} kind="Proposal decision" /> {p.deferrable ? <Pill text="deferrable" kind="Proposal" /> : null}
            <p className="rl-muted">{p.quoted_evidence || "No quoted evidence"}</p>
            {p.deferrable ? <button type="button" onClick={() => fetch(`${api}/settlement-proposals/${p.id}/decision`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "deferred" }) }).then(load)}>Defer</button> : <p className="rl-muted">Decide continuity-critical items on the Desk.</p>}
          </article>
        )) : <p className="studio-empty"><strong>No proposals yet</strong>Settle a chapter from the Desk to inspect deferred or pending canon changes here.</p>}
      </section>
      <section className="rl-section">
        <h2>Quality debt</h2>
        {ledger.qualityDebt.length ? ledger.qualityDebt.map((d, i) => <article className="rl-item" key={i}><Pill text={d.severity} kind="Quality debt" /> {d.message}<p className="rl-muted">{d.rationale}</p></article>) : <p className="studio-empty"><strong>No waived debt</strong>Record an L1 waiver on the Desk if you intentionally keep a finding.</p>}
      </section>
      <section className="rl-section">
        <h2>L2</h2>
        {(ledger.l2 || []).length ? (ledger.l2 || []).map((row, i) => <article className="rl-item" key={i}>Chapter {row.chapter_number}: <Pill text={l2Label(row.status)} kind="L2 status" /></article>) : <p className="studio-empty"><strong>L2 not_run (not passed)</strong>Run L2 from Finalize after a complete draft.</p>}
      </section>
      <section className="rl-section">
        <h2>Run history</h2>
        {ledger.runs.length ? ledger.runs.map((run) => <article className="rl-item" key={run.id}>{run.stage} <Pill text={run.status} kind="Generation status" /> {run.status === "interrupted" ? run.stage === "draft" ? "(read-only until Resume)" : "(retry from its chapter or setup screen)" : ""}</article>) : <p className="studio-empty"><strong>No runs yet</strong>Generate a plan or draft on the Desk to start a history row.</p>}
      </section>
    </div>
  );
}
