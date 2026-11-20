import { describe, expect, it } from 'vitest';
import { SystemClock } from './system-clock';

describe('SystemClock', () => {
  it('returns monotonic milliseconds and ISO UTC', () => {
    const clock = new SystemClock();
    const first = clock.nowMonoMs();
    const second = clock.nowMonoMs();

    expect(second).toBeGreaterThanOrEqual(first);
    expect(clock.nowUtc()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});
