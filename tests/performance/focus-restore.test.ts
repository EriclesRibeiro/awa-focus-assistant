import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import type { SessionRecord } from '@shared/domain/focus';
import { FocusEngine } from '@main/focus/focus-engine';
import { FakeClock } from '../focus/helpers/fake-clock';
import { FakeTimerPort } from '../focus/helpers/fake-timer-port';
import { InMemoryFocusStore } from '../focus/helpers/in-memory-focus-store';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import { makePersistedFocus, makeRestoreInput } from '../focus/helpers/fixtures';

function buildSessions(count: number): SessionRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `session-${index}`,
    workItemId: (index % 500) + 1,
    startedAtUtc: '2026-11-20T12:00:00.000Z',
    endedAtUtc: '2026-11-20T12:00:01.000Z',
    durationMs: 1000,
    endReason: 'switch',
  }));
}

describe('Focus restore performance', () => {
  it('restores 10k sessions within the p95 budget', async () => {
    const sessions = buildSessions(10_000);
    const timings: number[] = [];

    for (let run = 0; run < 20; run += 1) {
      const engine = new FocusEngine({
        clock: new FakeClock(),
        timers: new FakeTimerPort(),
        store: new InMemoryFocusStore(),
        logger: new RecordingLogger(),
      });

      const startedAt = performance.now();
      await engine.restore(
        makeRestoreInput({
          focus: makePersistedFocus({ workItemId: 1 }),
          sessions,
        }),
      );
      timings.push(performance.now() - startedAt);
    }

    const sorted = timings.sort((left, right) => left - right);
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
    expect(p95).toBeLessThanOrEqual(150);
  });
});
