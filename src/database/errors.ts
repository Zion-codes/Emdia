export type DatabaseErrorCode =
  "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "FORBIDDEN";

export interface DatabaseErrorData {
  currentPendingAmount?: number;
}

export class DatabaseError extends Error {
  readonly code: DatabaseErrorCode;
  readonly data?: DatabaseErrorData;

  constructor(
    code: DatabaseErrorCode,
    message: string,
    data?: DatabaseErrorData
  ) {
    super(message);
    this.name = "DatabaseError";
    this.code = code;
    this.data = data;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isDatabaseError(error: unknown): error is DatabaseError {
  return error instanceof DatabaseError;
}

export type DatabaseRecoveryErrorCode =
  | "RECOVERY_PENDING"
  | "DIRECTORY_UNAVAILABLE"
  | "BACKUP_UNAVAILABLE"
  | "BACKUP_UNREADABLE"
  | "BACKUP_SIDECAR_CONFLICT"
  | "TEMPORARY_FILE_UNAVAILABLE"
  | "ARCHIVE_CONFLICT"
  | "SIDECARS_UNAVAILABLE"
  | "PREPARATION_CONFLICT"
  | "PREPARATION_INVALID"
  | "RECOVERY_KEY_CONFLICT"
  | "INTEGRITY_CHECK_FAILED"
  | "RESET_FAILED";

export class DatabaseRecoveryError extends Error {
  readonly code: DatabaseRecoveryErrorCode;

  constructor(
    code: DatabaseRecoveryErrorCode,
    message: string,
    cause?: unknown
  ) {
    super(message);
    this.name = "DatabaseRecoveryError";
    this.code = code;
    if (cause !== undefined) {
      this.cause = cause;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isDatabaseRecoveryError(
  error: unknown
): error is DatabaseRecoveryError {
  return error instanceof DatabaseRecoveryError;
}

export type LocalDataResetErrorCode =
  | "DATABASE_RESET_FAILED"
  | "SAFETY_BACKUPS_DELETE_FAILED"
  | "SAFETY_BACKUP_KEY_DELETE_FAILED";

export class LocalDataResetError extends Error {
  readonly code: LocalDataResetErrorCode;

  constructor(code: LocalDataResetErrorCode, message: string, cause: unknown) {
    super(message);
    this.name = "LocalDataResetError";
    this.code = code;
    this.cause = cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
