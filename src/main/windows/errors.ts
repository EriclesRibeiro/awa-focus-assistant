import type { WindowErrorCode } from '@shared/domain/window';

export class WindowError extends Error {
  constructor(
    readonly code: WindowErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'WindowError';
  }
}
