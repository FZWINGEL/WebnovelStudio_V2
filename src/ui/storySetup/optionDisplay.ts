export function formatFieldValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")) {
      return value.map((item) => String(item)).join(", ");
    }
    return value.map((item) => formatFieldValue(item)).filter(Boolean).join("; ");
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, nested]) => `${key}: ${formatFieldValue(nested)}`)
      .join(" · ");
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function payloadFields(payload: Record<string, unknown> | undefined | null): Array<{ field: string; value: string }> {
  if (!payload) return [];
  return Object.entries(payload).map(([field, value]) => ({ field, value: formatFieldValue(value) }));
}

export interface ComparisonRow {
  field: string;
  left: unknown;
  right: unknown;
  equal: boolean;
}

export interface MergePreview {
  merged: Record<string, unknown>;
  contributedBy: Record<string, string>;
  parents?: Array<{ id: string; title: string }>;
}
