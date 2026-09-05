export type StatusTone = "idle" | "running" | "blocked" | "pending" | "risk" | "ok" | "failed" | "info";

const FACET_LABELS: Record<string, string> = {
  generation: "Generation",
  plan: "Plan",
  draft: "Draft",
  audit: "Audit",
  settlement: "Settlement",
  continuity: "Continuity",
};

export function toneFromLabel(text: string): StatusTone {
  const value = text.toLowerCase();
  if (value.includes("generat") || value === "running") return "running";
  if (value.includes("failed") || value.includes("cancelled")) return "failed";
  if (value.includes("blocked") || value.includes("issues")) return "blocked";
  if (value.includes("risk") || value.includes("overdue")) return "risk";
  if (
    value.includes("pending")
    || value.includes("partial")
    || value.includes("candidate")
    || value.includes("required")
    || value.includes("stale")
    || value.includes("queued")
  ) {
    return "pending";
  }
  if (
    value.includes("settled")
    || value.includes("approved")
    || value.includes("accepted")
    || value.includes("committed")
    || value.includes("passed")
    || value.includes("complete")
    || value.includes("resolved")
    || value === "clean"
    || value === "idle"
  ) {
    return value === "idle" ? "idle" : "ok";
  }
  return "info";
}

export function statusIcon(tone: StatusTone): string {
  switch (tone) {
    case "running":
      return "◐";
    case "blocked":
      return "!";
    case "pending":
      return "●";
    case "risk":
      return "⚠";
    case "ok":
      return "✓";
    case "failed":
      return "✕";
    case "info":
      return "ℹ";
    default:
      return "○";
  }
}

export function facetLabel(key: string): string {
  return FACET_LABELS[key] || key;
}

export function statusAriaLabel(kind: string, text: string): string {
  return `${kind}: ${text}`;
}

export function busyActionLabel(action: string, idleLabel: string): string {
  if (action === "save" || action === "commit-plan" || action === "approve" || action === "settle" || action === "summary" || action === "waiver" || action === "decision" || action === "edit-accept" || action === "add-proposal" || action === "reopen") {
    return "Saving";
  }
  if (action === "stop") return idleLabel;
  return "Generating…";
}

export function phaseLabel(phase: "plan" | "write" | "finalize"): string {
  if (phase === "plan") return "Plan";
  if (phase === "write") return "Write";
  return "Finalize";
}

export function threadKindLabel(title: string): string {
  if (title.startsWith("Overdue")) return "Overdue thread";
  if (title.startsWith("Pinned")) return "Pinned thread";
  if (title.startsWith("Due")) return "Due-soon thread";
  if (title.startsWith("Recently")) return "Resolved thread";
  return "Plot thread";
}
