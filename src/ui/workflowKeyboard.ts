export const WORKFLOW_KEYMAP = {
  nextCandidate: "ArrowDown",
  previousCandidate: "ArrowUp",
  commit: "Enter",
  regenerate: "r",
  overlay: "Escape",
  stop: "Escape",
  commandPalette: "P",
  advance: "Enter",
} as const;

export interface WorkflowKeyboardActions {
  focusNextCandidate?: () => void;
  focusPreviousCandidate?: () => void;
  focusCandidateAt?: (index: number) => void;
  commitFocused?: () => void;
  regenerate?: () => void;
  closeOverlay?: () => void;
  stop?: () => void;
  openCommandPalette?: () => void;
  advanceLoop?: () => void;
  generating?: boolean;
  generationHasFocus?: boolean;
}

function isTypingTarget(target: HTMLElement | null): boolean {
  return Boolean(
    target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable),
  );
}

export function handleWorkflowKey(event: KeyboardEvent, actions: WorkflowKeyboardActions): boolean {
  const target = event.target as HTMLElement | null;
  const typing = isTypingTarget(target);
  const meta = event.ctrlKey || event.metaKey;

  if (event.key === "Escape") {
    actions.closeOverlay?.();
    return true;
  }

  if (meta && event.shiftKey && event.key.toLowerCase() === "p") {
    event.preventDefault();
    actions.openCommandPalette?.();
    return true;
  }

  if (meta && event.shiftKey && event.key === "Enter") {
    event.preventDefault();
    actions.advanceLoop?.();
    return true;
  }

  if (meta && event.key === "Enter") {
    event.preventDefault();
    actions.commitFocused?.();
    return true;
  }

  if (event.altKey && event.key.toLowerCase() === "r") {
    event.preventDefault();
    actions.regenerate?.();
    return true;
  }

  if (event.altKey && /^[1-9]$/.test(event.key)) {
    event.preventDefault();
    actions.focusCandidateAt?.(Number(event.key) - 1);
    return true;
  }

  if (actions.generating && actions.generationHasFocus && (event.key === "." || event.code === "Period") && event.altKey) {
    event.preventDefault();
    actions.stop?.();
    return true;
  }

  if (typing) return false;

  if (event.key === "ArrowDown" || event.key === "ArrowRight") {
    actions.focusNextCandidate?.();
    return true;
  }
  if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
    actions.focusPreviousCandidate?.();
    return true;
  }
  return false;
}
