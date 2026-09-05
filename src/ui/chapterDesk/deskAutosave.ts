export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "failed";

/**
 * A small, UI-agnostic writer for fields which are edited while the view is
 * being re-rendered. Values are captured at schedule time and writes are
 * serialized, so a slower older request cannot finish after a newer value
 * and overwrite it.
 */
export interface SequencedSaver<T> {
  schedule(value: T): void;
  flush(): Promise<void>;
  cancel(): void;
}

export function createSequencedSaver<T>(
  save: (value: T) => Promise<void>,
  delay = 700,
): SequencedSaver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: T | undefined;
  let hasPending = false;
  let chain: Promise<void> = Promise.resolve();
  let cancelled = false;

  const drain = (): Promise<void> => {
    chain = chain.catch(() => undefined).then(async () => {
      while (hasPending && !cancelled) {
        const value = pending as T;
        pending = undefined;
        hasPending = false;
        await save(value);
      }
    });
    return chain;
  };

  return {
    schedule(value: T): void {
      cancelled = false;
      pending = value;
      hasPending = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
      // Debounced writes are best effort; explicit flush callers still get
      // the rejection so workflow actions can stop before using stale data.
      void drain().catch(() => undefined);
      }, delay);
    },
    flush(): Promise<void> {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      return drain();
    },
    cancel(): void {
      if (timer) clearTimeout(timer);
      timer = undefined;
      pending = undefined;
      hasPending = false;
      cancelled = true;
    },
  };
}

export function debounceSave(fn: () => void, delay = 700): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(fn, delay);
  };
}

export function saveStatusLabel(status: SaveStatus): string {
  if (status === "saving") return "Saving";
  if (status === "saved") return "Saved";
  if (status === "failed") return "Save failed";
  return "";
}
