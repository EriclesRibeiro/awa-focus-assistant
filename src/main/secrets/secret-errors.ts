export type SecretErrorCode =
  | 'SECRET_INVALID_INPUT'
  | 'SECRET_UNAVAILABLE'
  | 'SECRET_AMBIGUOUS'
  | 'SECRET_WRITE_FAILED'
  | 'SECRET_READ_FAILED'
  | 'SECRET_DELETE_FAILED';

export class SecretError extends Error {
  constructor(
    readonly code: SecretErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'SecretError';
  }
}
