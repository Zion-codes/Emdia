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
