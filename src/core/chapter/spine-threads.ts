import type { PlotThread } from "../models/index.js";

export interface SpineThreadBuckets {
  overdue: PlotThread[];
  pinned: PlotThread[];
  dueSoon: PlotThread[];
  recentlyResolved: PlotThread[];
}

export const DUE_SOON_WINDOW = 3;
export const RECENTLY_RESOLVED_WINDOW = 2;

export function classifySpineThreads(
  threads: PlotThread[],
  currentChapter: number,
  options?: { dueSoonWindow?: number; recentlyResolvedWindow?: number },
): SpineThreadBuckets {
  const dueSoonWindow = options?.dueSoonWindow ?? DUE_SOON_WINDOW;
  const recentlyResolvedWindow = options?.recentlyResolvedWindow ?? RECENTLY_RESOLVED_WINDOW;
  const overdue: PlotThread[] = [];
  const pinned: PlotThread[] = [];
  const dueSoon: PlotThread[] = [];
  const recentlyResolved: PlotThread[] = [];
  const seen = new Set<string>();

  const take = (bucket: PlotThread[], thread: PlotThread) => {
    if (!thread.id || seen.has(thread.id)) return;
    seen.add(thread.id);
    bucket.push(thread);
  };

  for (const thread of threads) {
    if (thread.retired_at) continue;
    const resolved = thread.status === "resolved";
    const dropped = thread.status === "dropped";
    if (resolved) {
      const resolvedAt = thread.resolved_in_chapter ?? thread.target_resolution_chapter ?? currentChapter;
      if (resolvedAt >= currentChapter - recentlyResolvedWindow) take(recentlyResolved, thread);
      continue;
    }
    if (dropped) continue;
    if (thread.target_resolution_chapter != null && thread.target_resolution_chapter < currentChapter) {
      take(overdue, thread);
      continue;
    }
    if (
      thread.target_resolution_chapter != null
      && thread.target_resolution_chapter <= currentChapter + dueSoonWindow
    ) {
      take(dueSoon, thread);
      continue;
    }
    if (thread.introduced_chapter === currentChapter || thread.status === "progressing") {
      take(pinned, thread);
    }
  }

  return { overdue, pinned, dueSoon, recentlyResolved };
}
