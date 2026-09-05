export interface InspectCard {
  id: string;
  title: string;
  meta: string;
  detail: string;
}

function text(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean).join(", ");
  return "";
}

export function canonCards(value: unknown): InspectCard[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw) => {
    const entity = (raw || {}) as Record<string, unknown>;
    const bits = [text(entity.category), text(entity.status), text(entity.role), text(entity.power_level)].filter(Boolean);
    const intro = entity.introduced_in_chapter != null ? `ch.${entity.introduced_in_chapter}` : "";
    return {
      id: text(entity.id) || text(entity.name),
      title: text(entity.name) || "Unnamed entity",
      meta: [...bits, intro].filter(Boolean).join(" · "),
      detail: text(entity.voice_description) || text(entity.aliases),
    };
  });
}

export function threadCards(value: unknown): InspectCard[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw) => {
    const thread = (raw || {}) as Record<string, unknown>;
    const due = thread.target_resolution_chapter != null ? `due ch.${thread.target_resolution_chapter}` : "";
    return {
      id: text(thread.id) || text(thread.title),
      title: text(thread.title) || "Untitled thread",
      meta: [text(thread.status), text(thread.category), due].filter(Boolean).join(" · "),
      detail: text(thread.description),
    };
  });
}

export function runCards(value: unknown): InspectCard[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw, index) => {
    const run = (raw || {}) as {
      sourceRunId?: string;
      isLatest?: boolean;
      options?: Array<{ title?: string }>;
      id?: string;
      stage?: string;
      status?: string;
    };
    const titles = (run.options || []).map((opt) => opt.title).filter(Boolean);
    return {
      id: run.sourceRunId || run.id || `run-${index + 1}`,
      title: run.isLatest ? "Latest run" : `Earlier run ${index + 1}`,
      meta: [run.sourceRunId || run.id, run.stage, run.status].filter(Boolean).join(" · "),
      detail: titles.join(" · ") || "No option titles",
    };
  });
}
