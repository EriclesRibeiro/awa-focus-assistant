import { useCallback, useRef, useState } from 'react';
import type { IpcError, IpcResult } from '@shared/contracts/ipc';
import { useMounted } from './use-mounted';

export type CommandState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'success' }
  | { status: 'error'; error: IpcError };

export interface Command<Args extends unknown[], T> {
  state: CommandState;
  run: (...args: Args) => Promise<IpcResult<T> | null>;
  reset: () => void;
}

export function useCommand<Args extends unknown[], T>(
  fn: (...args: Args) => Promise<IpcResult<T>>,
): Command<Args, T> {
  const mounted = useMounted();
  const pending = useRef(false);
  const [state, setState] = useState<CommandState>({ status: 'idle' });

  const run = useCallback(
    async (...args: Args): Promise<IpcResult<T> | null> => {
      if (pending.current) {
        return null;
      }
      pending.current = true;
      setState({ status: 'pending' });

      try {
        const result = await fn(...args);
        if (mounted.current) {
          setState(result.ok ? { status: 'success' } : { status: 'error', error: result.error });
        }
        return result;
      } catch {
        const error = internalError();
        if (mounted.current) {
          setState({ status: 'error', error });
        }
        return { ok: false, error };
      } finally {
        pending.current = false;
      }
    },
    [fn, mounted],
  );

  const reset = useCallback(() => {
    setState({ status: 'idle' });
  }, []);

  return { state, run, reset };
}

function internalError(): IpcError {
  return {
    code: 'IPC_INTERNAL',
    message: 'Falha interna na interface.',
    retryable: false,
  };
}
