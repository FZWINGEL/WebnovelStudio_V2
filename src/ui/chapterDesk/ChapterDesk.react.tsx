import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { deskRootClass, loadDeskChrome, persistDeskChrome } from "../studio/deskLayout.js";
import { canonCards, threadCards } from "../studio/inspectCards.js";
import type { ModelPickerSelection } from "../modelPicker/modelPickerState.js";
import { createSequencedSaver, saveStatusLabel, type SaveStatus } from "./deskAutosave.js";

export interface ChapterDeskReactProps {
  apiBaseUrl?: string;
  chapterId?: string;
  projectId?: string;
  modelName?: string;
  getSelection?: () => ModelPickerSelection;
}

type Phase = "plan" | "write" | "finalize";
type EvidenceTab = "context" | "audit" | "canon" | "threads";
type FindingView = {
  id: string;
  severity: string;
  type: string;
  message: string;
  quoted_span?: string | null;
  suggested_fix?: string | null;
  waivers?: Array<{ id: string; rationale: string }>;
};
type SpineThread = { id: string; title: string; target_resolution_chapter?: number | null };

export function ChapterDesk(props: ChapterDeskReactProps): React.ReactElement {
  const api = props.apiBaseUrl || "/api";
  const [phase, setPhase] = useState<Phase>("plan");
  const [tab, setTab] = useState<EvidenceTab>("context");
  const [snapshot, setSnapshot] = useState<Record<string, unknown> | null>(null);
  const [generating, setGenerating] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [focused, setFocused] = useState(0);
  const [error, setError] = useState("");
  const [prose, setProse] = useState("");
  const [actualSummary, setActualSummary] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [workingBeats, setWorkingBeats] = useState<Array<{ id?: string; order: number; instruction: string; expected_characters?: string[]; target_words?: number }>>([]);
  const [pinnedThreadIds, setPinnedThreadIds] = useState<string[]>([]);
  const [workingPlanFields, setWorkingPlanFields] = useState<Record<string, unknown>>({});
  const [workingPlanSourceOptionId, setWorkingPlanSourceOptionId] = useState("");
  const hasLocalPlan = useRef(false);
  const skipProseSave = useRef(true);
  const activeRunId = useRef("");
  const [stopping, setStopping] = useState(false);
  const [chrome, setChrome] = useState(() => loadDeskChrome(localStorage, typeof window === "undefined" ? 0 : window.innerWidth));

  const load = useCallback(() => {
    if (!props.chapterId) return Promise.resolve();
    return fetch(`${api}/chapters/${props.chapterId}/desk`)
      .then((res) => res.json())
      .then((json: { data?: Record<string, unknown>; error?: string; success?: boolean }) => {
        if (json.success === false) {
          setError(json.error || "Unable to load chapter desk");
          return;
        }
        const data = json.data || {};
        setSnapshot(data);
        skipProseSave.current = true;
        setProse((data.workingProse as { prose?: string } | undefined)?.prose || "");
        const chapterData = data.chapter as { beats?: Array<{ id?: string; order: number; instruction: string; expected_characters?: string[]; target_words?: number }>; working_plan_json?: Record<string, unknown> & { beats?: Array<{ id?: string; order: number; instruction: string; expected_characters?: string[]; target_words?: number }>; active_plot_thread_ids?: string[] }; active_plot_thread_ids?: string[] } | undefined;
        // A delayed refresh may predate an edit or even its completed autosave.
        if (!hasLocalPlan.current) {
          const plan = chapterData?.working_plan_json;
          setWorkingPlanFields(plan ? { ...plan } : {});
          setWorkingPlanSourceOptionId(String(plan?.sourceOptionId || plan?.source_option_id || ""));
          setWorkingBeats(plan?.beats || chapterData?.beats || []);
          setPinnedThreadIds(plan?.active_plot_thread_ids || chapterData?.active_plot_thread_ids || []);
        }
        setError("");
      });
  }, [api, props.chapterId]);

  useEffect(() => {
    // Do not autosave the previous chapter's buffer while the new snapshot is loading.
    skipProseSave.current = true;
    hasLocalPlan.current = false;
    void load();
  }, [load]);

  const proseSaver = useMemo(() => createSequencedSaver<string>(async (value) => {
    setSaveStatus("saving");
    try {
      const res = await fetch(`${api}/chapters/${props.chapterId}/working-prose`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prose: value }),
      });
      if (!res.ok) throw new Error("Working prose save failed");
      setSaveStatus("saved");
    } catch (error) {
      setSaveStatus("failed");
      throw error;
    }
  }, 700), [api, props.chapterId]);

  useEffect(() => {
    if (!props.chapterId) return;
    if (skipProseSave.current) {
      skipProseSave.current = false;
      return;
    }
    setSaveStatus("dirty");
    proseSaver.schedule(prose);
  }, [prose, proseSaver, props.chapterId]);



  const planOptions = useMemo(
    () => (snapshot?.planOptions as Array<{ id: string; title: string; summary?: string; payload?: { beats?: Array<{ order?: number; instruction?: string }> } }>) || [],
    [snapshot],
  );
  const findings = (snapshot?.findings as FindingView[] | undefined) || [];
  const l2Findings = (snapshot?.l2Findings as FindingView[] | undefined) || [];
  const spine = snapshot?.spineThreads as { overdue?: SpineThread[]; pinned?: SpineThread[]; dueSoon?: SpineThread[]; recentlyResolved?: SpineThread[] } | undefined;
  const chapters = (snapshot?.chapters as Array<{ id: string; chapter_number: number; title: string; approved_draft_id?: string | null }>) || [];
  const chapter = snapshot?.chapter as { title?: string; summary?: string; beats?: Array<{ id: string; order: number; instruction: string }>; working_plan_json?: Record<string, unknown>; approved_draft_id?: string | null } | undefined;
  const state = snapshot?.state as Record<string, unknown> | undefined;
  const latestDraft = snapshot?.latestDraft as { id?: string } | undefined;
  const latestRun = snapshot?.latestRun as { id?: string; stage?: string; status?: string; resumed_from_run_id?: string | null } | undefined;
  const segments = (snapshot?.segments as Array<{ id: string; beat_id: string; sequence: number }>) || [];
  const l2Status = String(snapshot?.l2Status || "not_run");
  const repairOffered = Boolean(snapshot?.repairOffered);
  const interrupted = latestRun?.stage === "draft" && latestRun.status === "interrupted";
  const queuedResume = latestRun?.stage === "draft" && latestRun.status === "queued" && Boolean(latestRun.resumed_from_run_id);
  const generationFacet = generating ? "running" : String(state?.generation || "idle");

  const planSaver = useMemo(() => createSequencedSaver<Record<string, unknown>>(async (payload) => {
    setSaveStatus("saving");
    try {
      const res = await fetch(`${api}/chapters/${props.chapterId}/working-plan`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Working plan save failed");
      setSaveStatus("saved");
    } catch (error) {
      setSaveStatus("failed");
      throw error;
    }
  }, 700), [api, props.chapterId]);

  const flushSaves = () => {
    void Promise.all([proseSaver.flush(), planSaver.flush()]).catch(() => undefined);
  };

  const flushSavesStrict = (): Promise<void> => {
    return Promise.all([proseSaver.flush(), planSaver.flush()]).then(() => undefined);
  };

  useEffect(() => () => { flushSaves(); }, [proseSaver, planSaver]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      handleWorkflowKey(event, {
        generating,
        commitFocused: () => {
          const optionId = planOptions[focused]?.id;
          if (optionId) void Promise.all([proseSaver.flush(), savePlan(workingBeats, pinnedThreadIds, true)]).then(() => runAction("commit-plan", `${api}/chapters/${props.chapterId}/plan/commit`, {
            ...(workingPlanSourceOptionId ? { optionId: workingPlanSourceOptionId } : { optionId }),
          })).catch((error: Error) => setError(error.message));
        },
        regenerate: () => { flushSaves(); setPhase("plan"); },
        focusNextCandidate: () => setFocused((i) => Math.min(planOptions.length - 1, i + 1)),
        focusPreviousCandidate: () => setFocused((i) => Math.max(0, i - 1)),
        stop: () => {
          stopActiveRun();
        },
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [api, focused, generating, planOptions, props.chapterId, stopping, pinnedThreadIds, workingBeats, workingPlanSourceOptionId]);

  const post = (url: string, body: unknown = {}) => {
    const selection = props.getSelection?.();
    const fromPicker = selection
      ? toGenerationRequestBody(selection)
      : props.modelName
        ? { model: props.modelName, modelName: props.modelName }
        : {};
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fromPicker, ...(typeof body === "object" && body ? body as Record<string, unknown> : {}) }),
    })
      .then(async (res) => {
        const json = await res.json() as { success?: boolean; error?: string; data?: Record<string, unknown> };
        if (!res.ok || json.success === false) throw new Error(json.error || url);
        return json.data || {};
      });
  };

  const runAction = (action: string, url: string, body: unknown = {}) => {
    setGenerating(true);
    setBusyAction(action);
    setError("");
    return post(url, body)
      .then(() => load())
      .catch((err: Error) => setError(err.message))
      .finally(() => {
        if (action === "generate-plan" || action === "write" || action === "start-resume" || action === "replace-segment" || action === "l2" || action === "repair" || action === "settle") activeRunId.current = "";
        setGenerating(false);
        setBusyAction("");
      });
  };

  const createRunId = (): string => typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : `desk-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const stopActiveRun = () => {
    const runId = activeRunId.current;
    if (!runId || stopping) return;
    setStopping(true);
    void fetch(`${api}/runs/${runId}/stop`, { method: "POST" })
      .then(() => load())
      .catch((err: Error) => setError(err.message))
      .finally(() => setStopping(false));
  };

  const savePlan = (
    beats = workingBeats,
    pins = pinnedThreadIds,
    immediate = false,
    fields = workingPlanFields,
    sourceOptionId = workingPlanSourceOptionId,
  ) => {
    if (!props.chapterId) return Promise.resolve();
    hasLocalPlan.current = true;
    const existing = chapter?.working_plan_json || {};
    const payload: Record<string, unknown> = {
      ...existing,
      ...fields,
      title: fields.title || existing.title || chapter?.title,
      summary: fields.summary || existing.summary || chapter?.summary,
      beats,
      active_plot_thread_ids: pins,
      ...(sourceOptionId ? {
        sourceOptionId,
        source_option_id: sourceOptionId,
      } : {}),
    };
    planSaver.schedule(payload);
    return immediate ? planSaver.flush() : Promise.resolve();
  };

  const primary = (snapshot?.primaryAction as { action?: string; label?: string } | undefined) || { action: "commit-plan", label: "Commit plan" };
  const proposals = (snapshot?.proposals as Array<{ id: string; kind: string; decision: string; criticality?: string; quoted_evidence?: string | null; payload?: Record<string, unknown>; origin?: string; source_draft_id?: string | null }>) || [];
  const approvedDraftId = String(chapter?.approved_draft_id || "");
  const hasStaleAnalyzerProposal = Boolean(approvedDraftId) && proposals.some((proposal) =>
    proposal.origin === "analyzer"
    && Boolean(proposal.source_draft_id)
    && proposal.source_draft_id !== approvedDraftId
    && (proposal.decision === "pending" || proposal.decision === "deferred"));
  const receipt = snapshot?.receipt as { id?: string; includedSources?: Array<{ id?: string; kind?: string; reason?: string }>; droppedSources?: Array<{ id?: string; kind?: string; dropReason?: string }> } | null;
  const actionLabel = (action: string, idle: string) => (generating && busyAction === action ? busyActionLabel(action, idle) : idle);
  const pillText = generating ? "Generating" : String(snapshot?.pill || "Idle");
  const pillTone = toneFromLabel(pillText);
  const updateChrome = (next: typeof chrome) => {
    setChrome(next);
    persistDeskChrome(next, localStorage);
  };
  const waiverIds = findings.flatMap((finding) => (finding.waivers || []).map((w) => w.id));

  const renderFindings = (rows: FindingView[], layer: string) => rows.map((finding) => (
    <article className="cd-finding" key={finding.id} aria-label={statusAriaLabel(`${layer} finding`, `${finding.severity} ${finding.type}`)} onClick={() => {
      if (!finding.quoted_span) return;
      flushSaves();
      setPhase("write");
      const index = prose.indexOf(finding.quoted_span);
      if (index >= 0) {
        const box = document.querySelector(".cd-prose") as HTMLTextAreaElement | null;
        box?.focus();
        box?.setSelectionRange(index, index + finding.quoted_span.length);
      }
    }}>
      <p><span className="studio-pill" data-tone={toneFromLabel(finding.severity)}><span aria-hidden="true">{statusIcon(toneFromLabel(finding.severity))}</span><span>{finding.severity}</span></span> <strong>{layer}</strong> · {finding.type}</p>
      <p>{finding.message}</p>
      {finding.quoted_span ? <blockquote>{finding.quoted_span}</blockquote> : null}
      {finding.suggested_fix ? <p className="cd-muted">{finding.suggested_fix}</p> : null}
      {(finding.waivers || []).length ? <p className="cd-muted">Waived: {finding.waivers!.map((w) => w.rationale).join("; ")}</p> : null}
      {layer === "L1" ? <button type="button" className="studio-btn" disabled={generating} onClick={() => {
        const rationale = window.prompt("Waiver rationale (required)") || "";
        if (rationale.trim()) void runAction("waiver", `${api}/findings/${finding.id}/waiver`, { rationale: rationale.trim() });
      }}>Record waiver</button> : null}
      {layer === "L1" ? <button type="button" className="studio-btn" disabled={generating || repairOffered} aria-busy={busyAction === "repair"} onClick={() => {
        const runId = createRunId();
        activeRunId.current = runId;
        void runAction("repair", `${api}/findings/${finding.id}/repair`, { runId });
      }}>{actionLabel("repair", repairOffered ? "Repair offered" : "Repair")}</button> : null}
    </article>
  ));

  const threadWidget = (title: string, marker: string, items?: SpineThread[]) => items?.length ? (
    <section className="cd-spine-threads" key={title} aria-label={title}>
      <h3>{title}</h3>
      <ul>{items.map((thread) => <li key={thread.id}><span className="studio-pill" data-tone={toneFromLabel(title)} aria-label={statusAriaLabel(threadKindLabel(title), thread.title)}><span aria-hidden="true">{marker}</span><span>{thread.title}</span></span>{thread.target_resolution_chapter ? ` · ch.${thread.target_resolution_chapter}` : ""} <button type="button" onClick={() => {
        const next = pinnedThreadIds.includes(thread.id) ? pinnedThreadIds : [...pinnedThreadIds, thread.id];
        setPinnedThreadIds(next);
        void savePlan(workingBeats, next, true);
      }} className="studio-btn">Pin</button></li>)}</ul>
    </section>
  ) : null;

  const facets = [
    ["generation", generationFacet],
    ["plan", String(state?.plan || "missing")],
    ["draft", String(state?.draft || "none")],
    ["audit", String(state?.audit || "required")],
    ["settlement", String(state?.settlement || "not_started")],
    ["continuity", String(state?.continuity || "clean")],
  ] as const;
  const inspectCards = tab === "canon" ? canonCards(snapshot?.canon) : threadCards(snapshot?.threads);

  return (
    <div className={deskRootClass(chrome)} aria-busy={generating}>
      <aside className="cd-pane" aria-label="Chapter spine">
        <div className="cd-status" role="status" aria-live="polite" data-busy={generating} aria-label={statusAriaLabel("Generation status", pillText)}>
          <span className="studio-pill" data-tone={pillTone}>
            <span className="cd-status-icon" aria-hidden="true">{statusIcon(pillTone)}</span>
            <span>{pillText}</span>
          </span>
        </div>
        <p className="cd-save">{saveStatusLabel(saveStatus)}</p>
        {error ? <p className="cd-error">{error}</p> : null}
        <h2 className="cd-chapter-title">{chapter?.title || "No chapter selected"}</h2>
        {!chapter ? <p className="studio-empty"><strong>Pick a chapter</strong>Use the list below, or finish Story Setup if this project has no outline yet.</p> : null}
        <div className="cd-facets" aria-label="Workflow facets">
          {facets.map(([key, value]) => (
            <span className="studio-pill" data-tone={toneFromLabel(value)} aria-label={statusAriaLabel(facetLabel(key), value)} key={key}>
              <span aria-hidden="true">{statusIcon(toneFromLabel(value))}</span>
              <span>{facetLabel(key)}: {value}</span>
            </span>
          ))}
        </div>
        {state?.continuity === "at_risk" ? <p className="cd-continuity-warning">Continuity is at risk. <button type="button" className="studio-btn" disabled={generating} onClick={() => runAction("reconcile", `${api}/projects/${props.projectId}/continuity/reconcile`, {})}>Reconcile continuity</button></p> : null}
        <ol className="cd-spine-list">
          {chapters.map((item) => (
            <li key={item.id}><a href={`/chapter-desk?projectId=${props.projectId}&chapterId=${item.id}`} aria-current={item.id === props.chapterId ? "page" : "false"}>{item.chapter_number}. {item.title}{item.approved_draft_id ? " ✓" : ""}</a></li>
          ))}
        </ol>
        {threadWidget("Overdue", "⚠", spine?.overdue)}
        {threadWidget("Pinned / this chapter", "📌", spine?.pinned)}
        {threadWidget("Due soon", "⏳", spine?.dueSoon)}
        {threadWidget("Recently resolved", "✓", spine?.recentlyResolved)}
        {interrupted ? <p>Interrupted run is read-only until Resume.</p> : null}
      </aside>
      <section className="cd-pane cd-workbench" aria-busy={generating}>
        <div className="cd-phases" role="tablist" aria-label="Chapter loop">
          {(["plan", "write", "finalize"] as const).map((name) => (
            <button type="button" className="studio-btn" key={name} role="tab" aria-selected={phase === name} onClick={() => { flushSaves(); setPhase(name); }}>{phaseLabel(name)}</button>
          ))}
        </div>
        <div className="cd-sticky-primary">
          <div>
            <p className="cd-kicker">Next step</p>
            <div className="cd-action-group" role="group" aria-label="Primary chapter actions">
              <button type="button" className="studio-btn studio-btn-danger cd-stop" hidden={!generating || !activeRunId.current} disabled={stopping} onClick={stopActiveRun}>{stopping ? "Stopping…" : "Stop"}</button>
              <button type="button" className="studio-btn studio-btn-primary cd-primary" disabled={generating && primary.action !== "stop"} onClick={() => {
            if (primary.action === "stop") {
              stopActiveRun();
            } else if (primary.action === "commit-plan") {
              void Promise.all([proseSaver.flush(), savePlan(workingBeats, pinnedThreadIds, true)]).then(() => runAction("commit-plan", `${api}/chapters/${props.chapterId}/plan/commit`, {
                ...(workingPlanSourceOptionId ? { optionId: workingPlanSourceOptionId } : {}),
              })).catch((error: Error) => setError(error.message));
            } else if (primary.action === "write") {
              const runId = createRunId();
              activeRunId.current = runId;
              void runAction("write", `${api}/chapters/${props.chapterId}/desk/write`, { runId });
            }
            else if (primary.action === "l1") void runAction("l1", `${api}/chapters/${props.chapterId}/audits/l1`, { draftId: latestDraft?.id });
            else if (primary.action === "approve") void runAction("approve", `${api}/drafts/${latestDraft?.id}/approve`, { expectedRevision: latestDraft?.id, waiverIds });
            else if (primary.action === "settle") {
              const runId = createRunId();
              activeRunId.current = runId;
              void runAction("settle", `${api}/chapters/${props.chapterId}/settlement`, { draftId: latestDraft?.id, runId });
            }
            else if (primary.action === "continue") {
              setGenerating(true);
              setBusyAction("continue");
              void flushSavesStrict().then(() => post(`${api}/chapters/${props.chapterId}/continue`)).then((next) => {
                const nextId = String((next as { id?: string }).id || "");
                if (nextId) {
                  location.href = `/chapter-desk?projectId=${encodeURIComponent(props.projectId || "")}&chapterId=${encodeURIComponent(nextId)}`;
                  return;
                }
                return load();
              }).catch((err: Error) => setError(err.message)).finally(() => {
                setGenerating(false);
                setBusyAction("");
              });
            }
          }}>{actionLabel(primary.action || "commit-plan", primary.label || "Commit plan")}</button>
            </div>
          </div>
          <div className="cd-action-group">
            <button type="button" className="studio-btn cd-chrome-btn" onClick={() => { flushSaves(); updateChrome({ ...chrome, evidenceCollapsed: !chrome.evidenceCollapsed, userPinnedEvidence: true }); }}>{chrome.evidenceCollapsed ? "Show evidence" : "Hide evidence"}</button>
            <button type="button" className="studio-btn cd-chrome-btn" onClick={() => { flushSaves(); updateChrome({ ...chrome, focusMode: !chrome.focusMode }); }}>{chrome.focusMode ? "Show panes" : "Focus prose"}</button>
          </div>
        </div>
        {phase === "plan" ? (
          <>
            <div className="cd-action-group" role="group" aria-label="Plan generation">
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "generate-plan"} onClick={() => {
                const runId = createRunId();
                activeRunId.current = runId;
                void runAction("generate-plan", `${api}/chapters/${props.chapterId}/desk/plan`, { runId });
              }}>{actionLabel("generate-plan", "Generate beat candidates")}</button>
              <button type="button" className="studio-btn" disabled={generating || !planOptions[focused]?.id} aria-busy={busyAction === "commit-plan"} onClick={() => {
                void Promise.all([proseSaver.flush(), savePlan(workingBeats, pinnedThreadIds, true)]).then(() => runAction("commit-plan", `${api}/chapters/${props.chapterId}/plan/commit`, {
                  ...(workingPlanSourceOptionId ? { optionId: workingPlanSourceOptionId } : {}),
                })).catch((error: Error) => setError(error.message));
              }}>{actionLabel("commit-plan", "Commit plan")}</button>
            </div>
            {planOptions.length ? planOptions.map((opt, index) => (
              <article className={`cd-beat ${index === focused ? "is-focused" : ""}`} key={opt.id} onClick={() => {
                setFocused(index);
                const payload = opt.payload as (Record<string, unknown> & { beats?: Array<{ id?: string; order?: number; instruction?: string; expected_characters?: string[]; target_words?: number }>; active_plot_thread_ids?: string[] }) | undefined;
                if (!payload) return;
                const nextBeats = (payload.beats || []).map((beat, beatIndex) => ({
                  id: beat.id || `beat-${beatIndex + 1}`,
                  order: beat.order || beatIndex + 1,
                  instruction: beat.instruction || "",
                  expected_characters: beat.expected_characters || [],
                  target_words: beat.target_words || 500,
                }));
                const nextPins = payload.active_plot_thread_ids || pinnedThreadIds;
                setWorkingPlanFields({ ...payload });
                setWorkingPlanSourceOptionId(opt.id);
                setWorkingBeats(nextBeats);
                setPinnedThreadIds(nextPins);
                void savePlan(nextBeats, nextPins, true, { ...payload }, opt.id);
              }}>
                <strong>{opt.title}</strong><p>{opt.summary}</p>
                <ol>{(opt.payload?.beats || []).map((beat, beatIndex) => <li key={beatIndex}>{beat.order || ""}. {beat.instruction}</li>)}</ol>
              </article>
            )) : <p className="studio-empty"><strong>No beat candidates yet</strong>Generate 2–3 beat-sheet candidates, inspect one, edit working beats, then Commit plan.</p>}
            <h3>Working beats</h3>
            {workingBeats.length ? null : <p className="studio-empty"><strong>No working beats yet</strong>Click a candidate above, or type beats here. Commit plan writes the authoritative revision.</p>}
            {workingBeats.map((beat, index) => (
              <article className="cd-beat cd-beat-edit" key={beat.id || index}>
                <label>Beat {beat.order} instruction
                  <textarea value={beat.instruction} onChange={(event) => {
                    const next = workingBeats.map((row, rowIndex) => rowIndex === index ? { ...row, instruction: event.target.value } : row);
                    setWorkingBeats(next);
                    setSaveStatus("dirty");
                    void savePlan(next, pinnedThreadIds);
                  }} />
                </label>
                <label>Expected characters
                  <input value={(beat.expected_characters || []).join(", ")} onChange={(event) => {
                    const next = workingBeats.map((row, rowIndex) => rowIndex === index ? { ...row, expected_characters: event.target.value.split(",").map((part) => part.trim()).filter(Boolean) } : row);
                    setWorkingBeats(next);
                    setSaveStatus("dirty");
                    void savePlan(next, pinnedThreadIds);
                  }} />
                </label>
                <label>Target words
                  <input type="number" value={beat.target_words || 500} onChange={(event) => {
                    const next = workingBeats.map((row, rowIndex) => rowIndex === index ? { ...row, target_words: Number(event.target.value) || 500 } : row);
                    setWorkingBeats(next);
                    setSaveStatus("dirty");
                    void savePlan(next, pinnedThreadIds);
                  }} />
                </label>
              </article>
            ))}
          </>
        ) : null}
        {phase === "write" ? (
          <>
            <div className="cd-beats">{(chapter?.beats || []).map((beat) => <article className="cd-beat" key={beat.id}>{beat.order}. {beat.instruction}</article>)}</div>
            <textarea className="cd-prose" value={prose} onChange={(e) => setProse(e.target.value)} aria-label="Chapter prose" />
            <div className="cd-action-group" role="group" aria-label="Draft generation">
              <button type="button" className="studio-btn studio-btn-danger cd-stop" hidden={!generating || !activeRunId.current} disabled={stopping} onClick={stopActiveRun}>{stopping ? "Stopping…" : "Stop"}</button>
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "write"} onClick={() => {
                const runId = createRunId();
                activeRunId.current = runId;
                void runAction("write", `${api}/chapters/${props.chapterId}/desk/write`, { runId });
              }}>{actionLabel("write", "Write draft")}</button>
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "save"} onClick={() => runAction("save", `${api}/chapters/${props.chapterId}/draft-revisions`, { prose })}>{actionLabel("save", "Save revision")}</button>
            </div>
            <div className="cd-action-group" role="group" aria-label="Resume controls">
              <button type="button" className="studio-btn" disabled={generating || !interrupted} aria-busy={busyAction === "resume"} onClick={() => runAction("resume", `${api}/runs/${latestRun?.id}/resume`)}>{actionLabel("resume", "Resume interrupted")}</button>
              <button type="button" className="studio-btn" disabled={generating || !queuedResume} aria-busy={busyAction === "start-resume"} onClick={() => {
                if (!latestRun?.id) return;
                activeRunId.current = latestRun.id;
                void runAction("start-resume", `${api}/chapters/${props.chapterId}/desk/write`, { runId: latestRun.id });
              }}>{actionLabel("start-resume", "Start resumed run")}</button>
            </div>
            {segments.map((segment) => (
              <article className="cd-beat" key={segment.id}>
                {segment.sequence}. {segment.beat_id}
                <button type="button" className="studio-btn" disabled={generating} onClick={() => {
                  const runId = createRunId();
                  activeRunId.current = runId;
                  void runAction("replace-segment", `${api}/drafts/${latestDraft?.id}/segments/${segment.id}/replace`, { instruction: "Rewrite only this beat.", runId });
                }}>Replace segment</button>
              </article>
            ))}
          </>
        ) : null}
        {phase === "finalize" ? (
          <>
            <p>L2 status: <span className="studio-pill" data-tone={toneFromLabel(l2Status)} aria-label={statusAriaLabel("L2 status", l2Status === "passed" ? "passed" : `${l2Status} (not passed)`)}><span aria-hidden="true">{statusIcon(toneFromLabel(l2Status))}</span><span>{l2Status === "passed" ? "passed" : `${l2Status} (not passed)`}</span></span></p>
            <div className="cd-action-group" role="group" aria-label="Finalize actions">
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "l1"} onClick={() => runAction("l1", `${api}/chapters/${props.chapterId}/audits/l1`, { draftId: latestDraft?.id })}>{actionLabel("l1", "Run L1")}</button>
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "l2"} onClick={() => {
                const runId = createRunId();
                activeRunId.current = runId;
                void runAction("l2", `${api}/drafts/${latestDraft?.id}/audits/l2`, { runId });
              }}>{actionLabel("l2", "Run L2")}</button>
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "approve"} onClick={() => runAction("approve", `${api}/drafts/${latestDraft?.id}/approve`, { expectedRevision: latestDraft?.id, waiverIds })}>{actionLabel("approve", "Approve")}</button>
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "settle"} onClick={() => {
                const runId = createRunId();
                activeRunId.current = runId;
                void runAction("settle", `${api}/chapters/${props.chapterId}/settlement`, { draftId: latestDraft?.id, runId });
              }}>{actionLabel("settle", "Settle")}</button>
              {hasStaleAnalyzerProposal ? <button type="button" className="studio-btn" data-action="dismiss-stale" disabled={generating} aria-busy={busyAction === "dismiss-stale"} onClick={() => runAction("dismiss-stale", `${api}/chapters/${props.chapterId}/settlement/dismiss-stale`, {})}>{actionLabel("dismiss-stale", "Dismiss stale analysis")}</button> : null}
            </div>
            <div className="cd-action-group" role="group" aria-label="Chapter continuation">
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "reopen"} onClick={() => runAction("reopen", `${api}/chapters/${props.chapterId}/reopen`)}>{actionLabel("reopen", "Reopen chapter")}</button>
              <button type="button" className="studio-btn" disabled={generating} aria-busy={busyAction === "continue"} onClick={() => {
                setGenerating(true);
                setBusyAction("continue");
                void Promise.all([proseSaver.flush(), planSaver.flush()]).then(() => post(`${api}/chapters/${props.chapterId}/continue`)).then((next) => {
                  const nextId = String((next as { id?: string }).id || "");
                  if (nextId) {
                    location.href = `/chapter-desk?projectId=${encodeURIComponent(props.projectId || "")}&chapterId=${encodeURIComponent(nextId)}`;
                    return;
                  }
                  return load();
                }).catch((err: Error) => setError(err.message)).finally(() => {
                  setGenerating(false);
                  setBusyAction("");
                });
              }}>{actionLabel("continue", "Continue")}</button>
            </div>
            <textarea className="cd-prose" value={prose} onChange={(e) => setProse(e.target.value)} aria-label="Chapter prose" />
            <label>Actual summary<textarea id="cd-summary" className="cd-prose" value={actualSummary} onChange={(event) => setActualSummary(event.target.value)} aria-label="Actual summary" /></label>
            <button type="button" className="studio-btn" data-action="summary" disabled={generating || !actualSummary.trim()} aria-busy={busyAction === "summary"} onClick={() => {
              const summary = actualSummary.trim();
              if (!summary) {
                setError("Actual summary is required");
                return;
              }
              void runAction("summary", `${api}/chapters/${props.chapterId}/settlement/manual-summary`, { actual_summary: summary });
            }}>{actionLabel("summary", "Commit actual summary")}</button>
            {proposals.map((proposal) => (
              <article className="cd-beat" key={proposal.id}>
                <strong>{proposal.kind}</strong> — {proposal.decision}
                <p>{proposal.quoted_evidence || "No quoted evidence"}</p>
                <button type="button" className="studio-btn" onClick={() => runAction("decision", `${api}/settlement-proposals/${proposal.id}/decision`, { decision: "accepted" })}>Accept</button>
                <button type="button" className="studio-btn" onClick={() => {
                  const raw = window.prompt("Edited payload JSON", JSON.stringify(proposal.payload || {}, null, 2)) || "";
                  try {
                    const payload = JSON.parse(raw) as Record<string, unknown>;
                    void runAction("edit-accept", `${api}/settlement-proposals/${proposal.id}/decision`, { decision: "accepted", payload });
                  } catch {
                    setError("Edited payload must be JSON");
                  }
                }}>Edit and accept</button>
                <button type="button" className="studio-btn" onClick={() => runAction("decision", `${api}/settlement-proposals/${proposal.id}/decision`, { decision: "rejected", decision_note: "Retain prior state" })}>Reject</button>
              </article>
            ))}
            <button type="button" className="studio-btn" disabled={generating} onClick={() => runAction("add-proposal", `${api}/chapters/${props.chapterId}/settlement/manual-proposal`, { kind: "character_state", payload: { status: "alive" }, quoted_evidence: "Author added", criticality: "continuity_critical" })}>Add proposal</button>
          </>
        ) : null}
      </section>
      <aside className="cd-pane cd-evidence-pane" aria-label="Evidence">
        <div className="cd-tabs" role="tablist" aria-label="Evidence tabs">
          {(["context", "audit", "canon", "threads"] as const).map((name) => (
            <button type="button" className="studio-btn" key={name} role="tab" aria-selected={tab === name} onClick={() => { flushSaves(); setTab(name); }}>{name[0].toUpperCase() + name.slice(1)}</button>
          ))}
        </div>
        {tab === "audit" ? (
          <div className="cd-evidence">
            <p>L1: <strong>{String((snapshot?.l1 as { status?: string } | undefined)?.status || "not_run")}</strong></p>
            {findings.length ? renderFindings(findings, "L1") : <p className="studio-empty"><strong>No L1 findings yet</strong>Run L1 from Finalize after a complete draft.</p>}
            <p>L2: <strong>{l2Status === "passed" ? "passed" : `${l2Status} (not passed)`}</strong></p>
            {renderFindings(l2Findings, "L2")}
          </div>
        ) : tab === "context" ? (
          <div className="cd-evidence">
            {receipt ? (
              <>
                <p><strong>Receipt</strong> {receipt.id}</p>
                <h3>Included sources</h3>
                <ul>{(receipt.includedSources || []).map((source) => <li key={source.id}>{source.kind}: {source.id} — {source.reason}</li>)}</ul>
                <h3>Dropped sources</h3>
                <ul>{(receipt.droppedSources || []).map((source) => <li key={source.id}>{source.kind}: {source.id} — {source.dropReason}</li>)}</ul>
              </>
            ) : <p className="studio-empty"><strong>No frozen receipt yet</strong>Write a draft to freeze application-authored context.</p>}
          </div>
        ) : (
          <div className="cd-evidence">
            {inspectCards.length ? inspectCards.map((card) => (
              <article className="cd-card" key={card.id}>
                <strong>{card.title}</strong>
                <p className="cd-muted">{card.meta}</p>
                {card.detail ? <p>{card.detail}</p> : null}
              </article>
            )) : <p className="studio-empty"><strong>{tab === "canon" ? "No canon entities yet" : "No plot threads yet"}</strong>{tab === "canon" ? "Commit characters and world from Story Setup to populate this list." : "Generate plot threads in Story Setup, then pin overdue or due-soon threads in the spine."}</p>}
          </div>
        )}
      </aside>
    </div>
  );
}
