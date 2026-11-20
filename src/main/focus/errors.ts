export type FocusErrorCode =
  | 'FOCUS_INVALID_WORK_ITEM'
  | 'FOCUS_NOT_RESTORED'
  | 'FOCUS_ALREADY_RESTORED'
  | 'FOCUS_SHUTTING_DOWN'
  | 'FOCUS_ENGINE_CLOSED'
  | 'FOCUS_INVALID_ARGUMENT';

export class FocusError extends Error {
  readonly retryable = false;

  constructor(
    readonly code: FocusErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'FocusError';
  }
}
