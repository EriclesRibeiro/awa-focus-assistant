import { clearInterval, clearTimeout, setInterval, setTimeout } from 'node:timers';
import type { Disposable } from '@shared/domain/focus';
import type { TimerPort } from '../focus/ports';

export class NodeTimerPort implements TimerPort {
  every(intervalMs: number, callback: () => void): Disposable {
    const handle = setInterval(callback, intervalMs);
    return {
      dispose: () => {
        clearInterval(handle);
      },
    };
  }

  after(delayMs: number, callback: () => void): Disposable {
    const handle = setTimeout(callback, delayMs);
    return {
      dispose: () => {
        clearTimeout(handle);
      },
    };
  }
}
