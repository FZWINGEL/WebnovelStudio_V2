const controllers = new Map<string, AbortController>();

export function registerRunController(runId: string): AbortController {
  const existing = controllers.get(runId);
  if (existing) return existing;
  const controller = new AbortController();
  controllers.set(runId, controller);
  return controller;
}

export function abortRunController(runId: string): boolean {
  const controller = controllers.get(runId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function releaseRunController(runId: string): void {
  controllers.delete(runId);
}

/**
 * Returns whether any generation is still unwinding in this process.
 *
 * A run can already be marked cancelled in SQLite while its provider is still
 * consuming the abort signal. Restore must wait for that in-memory work too.
 */
export function hasActiveRunControllers(): boolean {
  return controllers.size > 0;
}
