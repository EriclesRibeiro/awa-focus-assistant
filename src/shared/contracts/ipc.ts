export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcError };

export interface IpcError {
  code: string;
  message: string;
  retryable: boolean;
  /** Caminhos de campos inválidos; nunca valores. */
  details?: string[];
  /** Para IPC_RATE_LIMITED/IPC_BUSY. */
  retryAfterMs?: number;
}

export type WindowRole = 'bar' | 'settings';
