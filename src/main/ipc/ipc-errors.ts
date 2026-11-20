import type { IpcError } from '@shared/contracts/ipc';

export class IpcFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly retryAfterMs?: number,
    readonly details?: string[],
  ) {
    super(message);
    this.name = 'IpcFailure';
  }
}

export function unauthorized(): IpcFailure {
  return new IpcFailure('IPC_UNAUTHORIZED', 'Remetente não autorizado.', false);
}

export function invalidArgument(details?: string[]): IpcFailure {
  return new IpcFailure('IPC_INVALID_ARGUMENT', 'Argumentos inválidos.', false, undefined, details);
}

export function rateLimited(retryAfterMs: number): IpcFailure {
  return new IpcFailure(
    'IPC_RATE_LIMITED',
    'Muitas solicitações; tente novamente em instantes.',
    true,
    retryAfterMs,
  );
}

export function busy(retryAfterMs: number): IpcFailure {
  return new IpcFailure('IPC_BUSY', 'Outra operação está em andamento.', true, retryAfterMs);
}

export function payloadTooLarge(): IpcFailure {
  return new IpcFailure('IPC_PAYLOAD_TOO_LARGE', 'Payload acima do limite.', false);
}

export function toIpcError(error: unknown): IpcError {
  if (error instanceof IpcFailure) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.details ? { details: error.details } : {}),
      ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
    };
  }

  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    const typed = error as {
      code: string;
      message?: unknown;
      retryable?: unknown;
    };
    const message =
      typeof typed.message === 'string' && typed.message.length > 0
        ? typed.message
        : 'Falha na operação.';
    return {
      code: typed.code,
      message,
      retryable: typed.retryable === true,
    };
  }

  return {
    code: 'IPC_INTERNAL',
    message: 'Falha interna na IPC.',
    retryable: false,
  };
}
