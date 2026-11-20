import type { AdoErrorCode, AdoWarning, AdoWarningAction } from '@shared/domain/ado';
import type { HttpResponse } from './http-client';

const DEFAULT_RETRY_AFTER_MS = 60_000;

const MESSAGES: Record<AdoErrorCode, string> = {
  ADO_INVALID_INPUT: 'Dados de conexão inválidos.',
  ADO_UNAUTHORIZED: 'O PAT expirou ou não tem permissão.',
  ADO_MISSING_SECRET: 'Nenhum PAT configurado.',
  ADO_FORBIDDEN: 'Sem permissão para acessar o projeto.',
  ADO_NOT_FOUND: 'Item ou projeto não encontrado.',
  ADO_CONFLICT: 'O estado do item mudou.',
  ADO_VALIDATION: 'A requisição foi rejeitada pelo Azure DevOps.',
  ADO_RATE_LIMITED: 'Limite de requisições do Azure DevOps.',
  ADO_SERVER: 'O Azure DevOps está indisponível.',
  ADO_NETWORK: 'Falha de rede ao acessar o Azure DevOps.',
  ADO_TIMEOUT: 'Tempo esgotado ao acessar o Azure DevOps.',
  ADO_INVALID_RESPONSE: 'Resposta inválida do Azure DevOps.',
  ADO_PAYLOAD_TOO_LARGE: 'A resposta do Azure DevOps excedeu o limite.',
  ADO_REDIRECT_BLOCKED: 'Redirecionamento do Azure DevOps bloqueado.',
  ADO_NO_INPROGRESS_STATE: 'O tipo do work item não tem estado InProgress.',
  ADO_UNKNOWN_STATE: 'Estado do work item desconhecido.',
  ADO_ITEM_LIMIT: 'A lista excedeu o limite de itens.',
  ADO_NOT_CONNECTED: 'Não conectado ao Azure DevOps.',
  ADO_OFFLINE: 'Azure DevOps indisponível; usando o cache.',
};

export class AdoError extends Error {
  constructor(
    readonly code: AdoErrorCode,
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
    readonly retryAfterUtc?: string | null,
  ) {
    super(message);
    this.name = 'AdoError';
  }
}

export function isAdoError(error: unknown): error is AdoError {
  return error instanceof AdoError;
}

export function errorMessage(code: AdoErrorCode): string {
  return MESSAGES[code];
}

export interface RetryAfter {
  retryAfterMs: number;
  retryAfterUtc: string;
}

export function parseRetryAfter(
  headers: Record<string, string>,
  nowUtc: string,
  maxMs: number,
): RetryAfter {
  const raw = headers['retry-after'];
  const nowMs = Date.parse(nowUtc);
  let seconds = DEFAULT_RETRY_AFTER_MS / 1000;

  if (raw) {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      seconds = Number(trimmed);
    } else {
      const target = Date.parse(trimmed);
      if (!Number.isNaN(target)) {
        seconds = (target - nowMs) / 1000;
      }
    }
  }

  const boundedMs = Math.min(Math.max(0, seconds * 1000), maxMs);
  return {
    retryAfterMs: boundedMs,
    retryAfterUtc: new Date(nowMs + boundedMs).toISOString(),
  };
}

export function mapHttpError(
  status: number,
  headers: Record<string, string>,
  nowUtc: string,
  maxRetryAfterMs: number,
): AdoError {
  if (status === 400) {
    return new AdoError('ADO_VALIDATION', MESSAGES.ADO_VALIDATION, false, status);
  }
  if (status === 401) {
    return new AdoError('ADO_UNAUTHORIZED', MESSAGES.ADO_UNAUTHORIZED, false, status);
  }
  if (status === 403) {
    return new AdoError('ADO_FORBIDDEN', MESSAGES.ADO_FORBIDDEN, false, status);
  }
  if (status === 404) {
    return new AdoError('ADO_NOT_FOUND', MESSAGES.ADO_NOT_FOUND, false, status);
  }
  if (status === 409) {
    return new AdoError('ADO_CONFLICT', MESSAGES.ADO_CONFLICT, false, status);
  }
  if (status === 429) {
    const retry = parseRetryAfter(headers, nowUtc, maxRetryAfterMs);
    return new AdoError(
      'ADO_RATE_LIMITED',
      MESSAGES.ADO_RATE_LIMITED,
      true,
      status,
      retry.retryAfterUtc,
    );
  }
  if (status >= 300 && status < 400) {
    return new AdoError('ADO_REDIRECT_BLOCKED', MESSAGES.ADO_REDIRECT_BLOCKED, false, status);
  }
  if (status >= 500) {
    return new AdoError('ADO_SERVER', MESSAGES.ADO_SERVER, true, status);
  }
  return new AdoError('ADO_INVALID_RESPONSE', MESSAGES.ADO_INVALID_RESPONSE, true, status);
}

export function mapNetworkError(error: unknown): AdoError {
  if (error instanceof AdoError) {
    return error;
  }

  const name = error instanceof Error ? error.name : '';
  const cause =
    typeof error === 'object' && error !== null && 'cause' in error
      ? (error as { cause?: unknown }).cause
      : undefined;
  const causeMessage =
    cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const message =
    `${error instanceof Error ? error.message : String(error)} ${causeMessage}`.toLowerCase();

  if (name === 'TimeoutError' || name === 'AbortError' || message.includes('timeout')) {
    return new AdoError('ADO_TIMEOUT', MESSAGES.ADO_TIMEOUT, true);
  }
  if (message.includes('redirect')) {
    return new AdoError('ADO_REDIRECT_BLOCKED', MESSAGES.ADO_REDIRECT_BLOCKED, false);
  }
  return new AdoError('ADO_NETWORK', MESSAGES.ADO_NETWORK, true);
}

export interface EnsureOkOptions {
  nowUtc: string;
  maxRetryAfterMs: number;
}

export function ensureOk<T>(response: HttpResponse<T>, options: EnsureOkOptions): void {
  if (response.status >= 200 && response.status < 300) {
    return;
  }
  throw mapHttpError(response.status, response.headers, options.nowUtc, options.maxRetryAfterMs);
}

export function warningForError(error: AdoError, action: AdoWarningAction = 'retry'): AdoWarning {
  return {
    code: error.code,
    severity: error.retryable ? 'warn' : 'error',
    message: error.message,
    action,
    retryAfterUtc: error.retryAfterUtc ?? null,
  };
}

export function warning(
  code: string,
  message: string,
  action: AdoWarningAction = 'none',
  severity: AdoWarning['severity'] = 'warn',
  extra: Pick<AdoWarning, 'workItemId' | 'retryAfterUtc'> = {},
): AdoWarning {
  return { code, severity, message, action, ...extra };
}
