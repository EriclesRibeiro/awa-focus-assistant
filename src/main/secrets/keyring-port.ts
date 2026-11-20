export interface KeyringPort {
  setPassword(target: string, service: string, username: string, password: string): Promise<void>;
  getPassword(target: string, service: string, username: string): Promise<string | null>;
  deletePassword(target: string, service: string, username: string): Promise<boolean>;
}

export type KeyringFailureKind =
  'not-found' | 'unavailable' | 'ambiguous' | 'invalid-input' | 'io' | 'unknown';

export interface KeyringFailure {
  kind: KeyringFailureKind;
  message: string;
}

export class KeyringError extends Error {
  constructor(
    readonly kind: KeyringFailureKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'KeyringError';
  }
}

/**
 * Normaliza o erro do binding nativo. O texto original pode conter apenas o
 * nome do erro do cofre; o valor do segredo nunca faz parte da mensagem.
 */
export function classifyKeyringFailure(error: unknown): KeyringFailure {
  if (error instanceof KeyringError) {
    return { kind: error.kind, message: error.message };
  }

  const message = error instanceof Error ? error.message : String(error);
  const compact = message.toLowerCase().replace(/[\s_-]+/g, '');

  if (compact.includes('noentry')) {
    return { kind: 'not-found', message };
  }
  if (compact.includes('ambiguous')) {
    return { kind: 'ambiguous', message };
  }
  if (
    compact.includes('platformfailure') ||
    compact.includes('nostorageaccess') ||
    compact.includes('notsupportedbystore') ||
    compact.includes('storeunavailable')
  ) {
    return { kind: 'unavailable', message };
  }
  if (
    compact.includes('badencoding') ||
    compact.includes('toolong') ||
    compact.includes('invalid')
  ) {
    return { kind: 'invalid-input', message };
  }
  if (compact === 'io' || compact.startsWith('io:') || compact.includes('ioerror')) {
    return { kind: 'io', message };
  }

  return { kind: 'unknown', message };
}
