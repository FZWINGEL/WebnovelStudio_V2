import type { Response } from "express";
import { ProviderError } from "../core/providers/types.js";
import { DatabaseRecoveryError, WorkflowConflictError } from "../db/errors.js";

export function mapErrorToJson(err: unknown): { status: number; body: Record<string, unknown> } {
  if (err instanceof DatabaseRecoveryError) {
    return {
      status: 500,
      body: {
        success: false,
        code: err.code,
        error: err.message,
        backupPath: err.backupPath,
      },
    };
  }
  if (err instanceof WorkflowConflictError) {
    return {
      status: 409,
      body: {
        success: false,
        code: err.code,
        error: err.message,
      },
    };
  }
  if (err instanceof ProviderError) {
    return {
      status: 502,
      body: {
        success: false,
        code: "PROVIDER_ERROR",
        error: err.message,
        kind: err.failure.kind,
        retryable: err.failure.retryable,
      },
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { status: 500, body: { success: false, error: message } };
}

export function sendMappedError(res: Response, err: unknown): void {
  const mapped = mapErrorToJson(err);
  res.status(mapped.status).json(mapped.body);
}
