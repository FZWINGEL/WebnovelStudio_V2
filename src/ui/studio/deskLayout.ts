export const DESK_LAYOUT_KEY = "wsv2.desk.layout";
export const DESK_CHROME_KEY = "wsv2.desk.chrome";
export const EVIDENCE_COLLAPSE_WIDTH = 1366;

export interface DeskChrome {
  evidenceCollapsed: boolean;
  focusMode: boolean;
  userPinnedEvidence?: boolean;
}

export function shouldAutoCollapseEvidence(width: number): boolean {
  return width > 0 && width < EVIDENCE_COLLAPSE_WIDTH;
}

export function loadDeskChrome(
  storage: { getItem(key: string): string | null },
  width = 0,
): DeskChrome {
  try {
    const stored = JSON.parse(storage.getItem(DESK_CHROME_KEY) || "null") as DeskChrome | null;
    if (stored && typeof stored.evidenceCollapsed === "boolean") {
      if (stored.userPinnedEvidence) return stored;
      return {
        ...stored,
        evidenceCollapsed: stored.evidenceCollapsed || shouldAutoCollapseEvidence(width),
      };
    }
  } catch {
    // Ignore unreadable chrome prefs.
  }
  return {
    evidenceCollapsed: shouldAutoCollapseEvidence(width),
    focusMode: false,
  };
}

export function persistDeskChrome(
  chrome: DeskChrome,
  storage: { setItem(key: string, value: string): void },
): void {
  storage.setItem(DESK_CHROME_KEY, JSON.stringify(chrome));
}

export function deskRootClass(chrome: DeskChrome): string {
  const parts = ["cd-root"];
  if (chrome.evidenceCollapsed) parts.push("is-evidence-collapsed");
  if (chrome.focusMode) parts.push("is-focus");
  return parts.join(" ");
}
