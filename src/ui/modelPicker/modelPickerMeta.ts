export interface ProviderMeta {
  id: string;
  name: string;
  color: string;
  letter: string;
}

export const PROVIDER_META: Record<string, ProviderMeta> = {
  claude: { id: "claude", name: "Claude Code", color: "#d97757", letter: "C" },
  codex: { id: "codex", name: "Codex CLI", color: "#6ea8fe", letter: "X" },
  cursor: { id: "cursor", name: "Cursor Agent", color: "#a78bfa", letter: "R" },
  grok: { id: "grok", name: "Grok Build", color: "#f4d03f", letter: "G" },
  opencode: { id: "opencode", name: "OpenCode", color: "#34d399", letter: "O" },
  mock: { id: "mock", name: "Mock Engine", color: "#94a3b8", letter: "M" },
};

export function getProviderMeta(providerId: string): ProviderMeta {
  return (
    PROVIDER_META[providerId] ?? {
      id: providerId,
      name: providerId,
      color: "#8b949e",
      letter: providerId.slice(0, 1).toUpperCase() || "?",
    }
  );
}

export function formatContextWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`;
  return String(tokens);
}

export const FAVORITES_STORAGE_KEY = "webnovelstudio.model-picker.favorites";
export const CATALOG_STORAGE_KEY = "webnovelstudio.model-picker.catalog";

export type BrowsedSection = "favorites" | string;

export interface FavoriteEntry {
  provider: string;
  model: string;
}

export function modelPickerJumpCommandForIndex(index: number): string | null {
  if (index < 0 || index > 8) return null;
  return `modelPicker.jump.${index + 1}`;
}

export function modelPickerJumpIndexFromCommand(command: string): number | null {
  const match = /^modelPicker\.jump\.([1-9])$/.exec(command);
  if (!match) return null;
  return Number(match[1]) - 1;
}

export function jumpLabelForIndex(index: number, isMac: boolean): string | null {
  if (index < 0 || index > 8) return null;
  return `${isMac ? "⌘" : "Ctrl+"}${index + 1}`;
}
