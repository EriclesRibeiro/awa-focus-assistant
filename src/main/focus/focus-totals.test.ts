import { describe, expect, it } from 'vitest';
import { FocusTotals } from './focus-totals';
import { makeSession } from '../../../tests/focus/helpers/fixtures';

describe('FocusTotals', () => {
  it('loads sessions and sums by work item', () => {
    const totals = new FocusTotals();
    totals.load([
      makeSession({ id: 'a', workItemId: 1234, durationMs: 1000 }),
      makeSession({ id: 'b', workItemId: 1234, durationMs: 2000 }),
      makeSession({ id: 'c', workItemId: 5678, durationMs: 3000 }),
    ]);

    expect(totals.totalFor(1234)).toBe(3000);
    expect(totals.totalFor(5678)).toBe(3000);
    expect(totals.totalFor(9999)).toBe(0);
  });

  it('deduplicates sessions by id', () => {
    const totals = new FocusTotals();
    const session = makeSession({ id: 'same', durationMs: 5000 });

    totals.add(session);
    totals.add({ ...session, durationMs: 9000 });

    expect(totals.totalFor(session.workItemId)).toBe(5000);
  });

  it('includes the active session in projections', () => {
    const totals = new FocusTotals();
    totals.add(makeSession({ id: 'a', workItemId: 1234, durationMs: 1000 }));

    expect(totals.project([1234, 5678], { workItemId: 1234, elapsedMs: 500 })).toEqual([
      { workItemId: 1234, totalMs: 1500 },
      { workItemId: 5678, totalMs: 0 },
    ]);
  });

  it('ignores negative or unsafe durations', () => {
    const totals = new FocusTotals();
    totals.add(makeSession({ id: 'negative', durationMs: -1 }));
    totals.add(makeSession({ id: 'unsafe', durationMs: Number.MAX_SAFE_INTEGER + 1 }));

    expect(totals.totalFor(1234)).toBe(0);
  });
});
