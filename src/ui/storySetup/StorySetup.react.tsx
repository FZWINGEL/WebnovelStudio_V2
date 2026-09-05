import React, { useEffect, useState } from "react";
import { toGenerationRequestBody } from "../studio/studioModelSelection.js";
import { statusAriaLabel, statusIcon, toneFromLabel } from "../studio/statusDisplay.js";
import type { ModelPickerSelection } from "../modelPicker/modelPickerState.js";
import { payloadFields, type ComparisonRow, type MergePreview } from "./optionDisplay.js";
import type { SetupChecklist } from "../../core/story/setup-checklist.js";

export interface StorySetupReactProps {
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

export function StorySetup(props: StorySetupReactProps): React.ReactElement {
  const api = props.apiBaseUrl || "/api";
  const [boards, setBoards] = useState<Array<{ stage: string; label: string; latest: OptionCard[] }>>([]);
  const [generating, setGenerating] = useState(false);
  const [generatingStage, setGeneratingStage] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState<ComparisonRow[] | null>(null);
  const [mergePreview, setMergePreview] = useState<MergePreview | null>(null);
  const [checklist, setChecklist] = useState<SetupChecklist | null>(null);

  const load = () => {
    if (!props.projectId) return;
    void Promise.all([
      ...STAGES.map(async ([stage, label]) => {
        const json = await fetch(`${api}/projects/${props.projectId}/options?stage=${stage}`).then((r) => r.json()) as { data: OptionCard[] };
        return { stage, label, latest: json.data || [] };
      }),
      fetch(`${api}/projects/${props.projectId}/setup-checklist`).then((r) => r.json()) as Promise<{ data?: SetupChecklist }>,
    ]).then((rows) => {
      const boardRows = rows.slice(0, STAGES.length) as Array<{ stage: string; label: string; latest: OptionCard[] }>;
      const check = rows[STAGES.length] as { data?: SetupChecklist };
      setBoards(boardRows);
      setChecklist(check.data || null);
    });
  };

  useEffect(() => { load(); }, [api, props.projectId]);

  useEffect(() => {
    if (selected.length !== 2 || !props.projectId) {
      setComparison(null);
      return;
    }
    void fetch(`${api}/projects/${props.projectId}/options/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leftId: selected[0], rightId: selected[1] }),
    }).then((res) => res.json()).then((json: { data?: ComparisonRow[] }) => setComparison(json.data || []));
  }, [api, props.projectId, selected]);

  const post = (url: string, body: unknown) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...toGenerationRequestBody(props.getSelection?.()),
        ...(typeof body === "object" && body ? body as Record<string, unknown> : {}),
      }),
    }).then(async (res) => {
      const json = await res.json() as { success?: boolean; error?: string };
      if (!res.ok || json.success === false) throw new Error(json.error || url);
      load();
    });

  const runAction = (stage: string, url: string, body: unknown = {}) => {
    setGenerating(true);
    setGeneratingStage(stage);
    setError("");
    return post(url, body).catch((err: Error) => setError(err.message)).finally(() => {
      setGenerating(false);
      setGeneratingStage("");
    });
  };

  const titles = new Map(boards.flatMap((board) => board.latest.map((opt) => [opt.id, opt.title] as const)));

  return (
    <div className="ss-root" aria-busy={generating}>
      <h1>Story Setup</h1>
      <p className="ss-muted">Generate candidates, inspect or edit them, then Commit. Regenerating never deletes earlier rows.</p>
      {generating ? <p className="ss-status" role="status" aria-live="polite" aria-label={statusAriaLabel("Generation status", "Generating")}>Generating…</p> : null}
      {error ? <p className="ss-error">{error}</p> : null}
      <ul className="ss-checklist" aria-label="Setup checklist">
        {(checklist?.items || []).map((item) => (
          <li key={item.id} data-done={item.done}>
            <span className="studio-pill" data-tone={item.done ? "ok" : "pending"} aria-label={statusAriaLabel(item.label, item.done ? "done" : "not done")}>
              <span aria-hidden="true">{item.done ? "✓" : "○"}</span>
              <span>{item.label}{item.applicable ? "" : " (n/a)"}</span>
            </span>
          </li>
        ))}
      </ul>
      {checklist && !checklist.ready ? <p className="ss-error">Early Chapter Desk is allowed. Warnings: {checklist.warnings.join("; ")}</p> : null}
      {checklist && !checklist.items.find((item) => item.id === "terminology")?.done ? (
        <button type="button" onClick={() => runAction("terms", `${api}/projects/${props.projectId}/setup-checklist/terminology`)}>Mark terminology reviewed</button>
      ) : null}
      <p><a href={`/chapter-desk?projectId=${props.projectId || ""}`}>Enter Chapter Desk early</a> — warnings stay visible instead of blocking.</p>
      {comparison ? (
        <section className="ss-compare">
          <h2>Field comparison</h2>
          <table>
            <thead><tr><th>Field</th><th>Left</th><th>Right</th></tr></thead>
            <tbody>
              {comparison.map((row) => (
                <tr className={row.equal ? "is-equal" : "is-diff"} key={row.field}>
                  <th>{row.field}</th>
                  <td>{typeof row.left === "string" ? row.left : JSON.stringify(row.left)}</td>
                  <td>{typeof row.right === "string" ? row.right : JSON.stringify(row.right)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {mergePreview ? (
        <section className="ss-compare">
          <h2>Merge preview</h2>
          <dl className="ss-fields">
            {payloadFields(mergePreview.merged).map((field) => (
              <div className="ss-field" key={field.field}>
                <dt>{field.field}</dt>
                <dd>{field.value} <span className="ss-muted">← {titles.get(mergePreview.contributedBy[field.field] || "") || mergePreview.contributedBy[field.field]}</span></dd>
              </div>
            ))}
          </dl>
          <button type="button" disabled={generating} onClick={() => runAction("merge", `${api}/projects/${props.projectId}/options/merge`, { optionIds: selected }).then(() => { setSelected([]); setMergePreview(null); })}>Confirm merge</button>
          <button type="button" onClick={() => setMergePreview(null)}>Cancel preview</button>
        </section>
      ) : null}
      {boards.map((board) => (
        <section className="ss-board" key={board.stage}>
          <div className="ss-board-head">
            <h2>{board.label}</h2>
            <div className="ss-board-actions" role="group" aria-label={`${board.label} actions`}>
              <button
                type="button"
                className="ss-primary"
                disabled={generating}
                aria-busy={generating && generatingStage === board.stage}
                onClick={() => {
                  const row = STAGES.find((stage) => stage[0] === board.stage);
                  if (!row) return;
                  const body = row[3] === "extract" ? { text: "Qi, Dantian" } : {};
                  runAction(board.stage, `${api}/projects/${props.projectId}/${row[2]}`, body);
                }}
              >{generating && generatingStage === board.stage ? "Generating…" : board.latest.length ? "Regenerate" : "Generate candidates"}</button>
              <button
                type="button"
                disabled={generating}
                onClick={() => {
                  if (selected.length < 2) { setError("Select 2+ cards to merge"); return; }
                  void fetch(`${api}/projects/${props.projectId}/options/merge-preview`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ optionIds: selected }),
                  }).then((res) => res.json()).then((json: { data?: MergePreview }) => setMergePreview(json.data || null));
                }}
              >Merge selected</button>
            </div>
          </div>
          <div className="ss-options">
            {board.latest.length ? board.latest.map((opt) => (
              <article className="ss-card" key={opt.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(opt.id)}
                    onChange={(event) => {
                      setSelected((current) => event.target.checked ? [...current, opt.id] : current.filter((id) => id !== opt.id));
                      setMergePreview(null);
                    }}
                  /> Compare
                </label>
                <strong>{opt.title}</strong>
                <p>{opt.summary || ""}</p>
                <p>
                  <span className="studio-pill" data-tone={toneFromLabel(opt.status || "active")} aria-label={statusAriaLabel("Option status", opt.status || "active")}>
                    <span aria-hidden="true">{statusIcon(toneFromLabel(opt.status || "active"))}</span>
                    <span>{opt.status || "active"}</span>
                  </span>
                </p>
                <dl className="ss-fields">
                  {payloadFields(opt.payload).map((field) => (
                    <div className="ss-field" key={field.field}><dt>{field.field}</dt><dd>{field.value}</dd></div>
                  ))}
                </dl>
                <button type="button" className="ss-primary" disabled={generating} onClick={() => runAction("commit", `${api}/projects/${props.projectId}/options/commit`, { optionId: opt.id })}>{generating && generatingStage === "commit" ? "Saving" : "Commit"}</button>
              </article>
            )) : <p className="studio-empty"><strong>No {board.label.toLowerCase()} candidates yet</strong>Generate a board, inspect the fields, then Commit the ones that become canon.</p>}
          </div>
        </section>
      ))}
    </div>
  );
}
