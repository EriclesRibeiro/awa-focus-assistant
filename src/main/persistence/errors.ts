export type StoreErrorCode =
  | 'STORE_NOT_EXCLUSIVE'
  | 'STORE_INVALID_SCHEMA'
  | 'STORE_FILE_TOO_LARGE'
  | 'STORE_SCHEMA_TOO_NEW'
  | 'STORE_QUARANTINE_FAILED'
  | 'STORE_WRITE_FAILED'
  | 'STORE_READ_ONLY'
  | 'STORE_SESSIONS_APPEND_FAILED'
  | 'STORE_OUTBOX_CLEAR_FAILED'
  | 'STORE_NO_SCOPE'
  | 'STORE_CLOSED'
  | 'STORE_INVALID_ARGUMENT'
  | 'STORE_READ_FAILED';

export class StoreError extends Error {
  constructor(
    readonly code: StoreErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'StoreError';
  }
}
