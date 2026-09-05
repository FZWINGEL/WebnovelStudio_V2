export class DatabaseRecoveryError extends Error {
  readonly code = "DATABASE_RECOVERY_ERROR";
  readonly backupPath?: string;

  constructor(message: string, options?: { backupPath?: string; cause?: unknown }) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "DatabaseRecoveryError";
    this.backupPath = options?.backupPath;
  }
}

export class WorkflowConflictError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "WorkflowConflictError";
    this.code = code;
  }
}
