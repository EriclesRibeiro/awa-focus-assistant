import { describe, expect, it } from 'vitest';
import { AdoError } from '@main/azure/errors';
import {
  inProgressState,
  resolveCategory,
  StateCategoryResolver,
  type StateEntry,
} from '@main/azure/states';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

const STATES: StateEntry[] = [
  { name: 'New', category: 'Proposed' },
  { name: 'Active', category: 'InProgress' },
  { name: 'Closed', category: 'Completed' },
];

describe('StateCategoryResolver', () => {
  it('caches by type and refreshes after the TTL', async () => {
    const clock = new FakeClock();
    const logger = new RecordingLogger();
    let calls = 0;
    const resolver = new StateCategoryResolver({
      fetch: () => {
        calls += 1;
        return Promise.resolve(STATES);
      },
      logger,
      clock,
      ttlMs: 1000,
    });

    const first = await resolver.load('Task');
    expect(first.stale).toBe(false);
    expect(calls).toBe(1);

    await expect(resolver.load('Task')).resolves.toMatchObject({ stale: false });
    expect(calls).toBe(1);

    clock.advance(1001);
    await resolver.load('Task');
    expect(calls).toBe(2);
    expect(logger.records.some((entry) => entry.event === 'ado.states.resolved')).toBe(true);
  });

  it('falls back to a stale cache and fails without one', async () => {
    const clock = new FakeClock();
    const logger = new RecordingLogger();
    let fail = false;
    const resolver = new StateCategoryResolver({
      fetch: () => {
        if (fail) {
          return Promise.reject(new AdoError('ADO_SERVER', 'server', true));
        }
        return Promise.resolve(STATES);
      },
      logger,
      clock,
      ttlMs: 1000,
    });

    await resolver.load('Task');
    clock.advance(1001);
    fail = true;
    const stale = await resolver.load('Task');

    expect(stale.stale).toBe(true);
    expect(stale.states).toEqual(STATES);
    expect(logger.records.some((entry) => entry.event === 'ado.states.stale')).toBe(true);

    await expect(resolver.load('Bug')).rejects.toMatchObject({ code: 'ADO_SERVER' });
  });

  it('resolves categories and the first InProgress', async () => {
    const clock = new FakeClock();
    const resolver = new StateCategoryResolver({
      fetch: () => Promise.resolve(STATES),
      logger: new RecordingLogger(),
      clock,
      ttlMs: 1000,
    });

    await expect(resolver.resolve('Task', 'Active')).resolves.toBe('InProgress');
    await expect(resolver.inProgressState('Task')).resolves.toBe('Active');
    expect(resolveCategory(STATES, 'active')).toBe('InProgress');
    expect(resolveCategory(STATES, 'Missing')).toBe('Unknown');
    expect(inProgressState([])).toBeNull();
  });
});
