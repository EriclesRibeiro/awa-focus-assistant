import { performance } from 'node:perf_hooks';
import type { Clock } from '../focus/ports';

export class SystemClock implements Clock {
  nowMonoMs(): number {
    return performance.now();
  }

  nowUtc(): string {
    return new Date().toISOString();
  }
}
