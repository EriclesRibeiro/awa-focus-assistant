import { performance } from 'node:perf_hooks';
import type { Clock } from '@shared/contracts/time';

export class SystemClock implements Clock {
  nowMonoMs(): number {
    return performance.now();
  }

  nowUtc(): string {
    return new Date().toISOString();
  }
}
