import { describe, expect, it, vi } from 'vitest';
import type {
  FocusSnapshot,
  FocusTick,
  FocusWarning,
  SessionStartedEvent,
} from '@shared/domain/focus';
import {
  createFocusHarness,
  makePersistedFocus,
  makeRestoreInput,
  makeSelectCommand,
  restoreHarness,
} from '../../../tests/focus/helpers/fixtures';

describe('FocusEngine', () => {
  describe('select', () => {
    it('starts a session on the first selection', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const sessions: SessionStartedEvent[] = [];
      harness.engine.on('sessionStarted', (event) => sessions.push(event));

      const result = await harness.engine.select(makeSelectCommand(1234, 'cmd-1'));

      expect(result.changed).toBe(true);
      expect(result.persistence).toBe('persisted');
      expect(result.snapshot.focus).toMatchObject({
        workItemId: 1234,
        elapsedMs: 0,
        totalMs: 0,
        suspended: false,
      });
      expect(result.snapshot.focus?.sessionId).toBeDefined();
      expect(sessions).toEqual([
        expect.objectContaining({
          sessionId: result.snapshot.focus?.sessionId,
          workItemId: 1234,
          cause: 'select',
          commandId: 'cmd-1',
        }),
      ]);
      expect(harness.store.focus?.workItemId).toBe(1234);
      expect(harness.store.focus?.activeSession?.id).toBe(result.snapshot.focus?.sessionId);
      expect(harness.store.commits.at(-1)?.reason).toBe('select');
    });

    it('is a no-op when the task is already focused', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const first = await harness.engine.select(makeSelectCommand(1234, 'cmd-1'));
      const commitsBefore = harness.store.commits.length;
      const second = await harness.engine.select(makeSelectCommand(1234, 'cmd-2'));

      expect(second.changed).toBe(false);
      expect(second.snapshot.focus?.sessionId).toBe(first.snapshot.focus?.sessionId);
      expect(harness.store.commits.length).toBe(commitsBefore);
    });

    it('ends the previous session exactly on a switch', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const first = await harness.engine.select(makeSelectCommand(1234, 'cmd-1'));
      harness.advance(5000);

      const second = await harness.engine.select(makeSelectCommand(5678, 'cmd-2'));

      expect(second.changed).toBe(true);
      expect(second.endedSessionId).toBe(first.snapshot.focus?.sessionId);

      const ended = harness.store.sessions.get(first.snapshot.focus!.sessionId);
      expect(ended).toMatchObject({
        workItemId: 1234,
        durationMs: 5000,
        endReason: 'switch',
      });
      expect(harness.store.sessions).toHaveLength(1);
      expect(harness.engine.totalsFor([1234, 5678])).toEqual([
        { workItemId: 1234, totalMs: 5000 },
        { workItemId: 5678, totalMs: 0 },
      ]);
    });

    it('serializes concurrent switches with only one active session', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const results = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          harness.engine.select(makeSelectCommand(index + 1, `cmd-${index}`)),
        ),
      );

      expect(results.every((result) => result.changed)).toBe(true);
      expect(harness.store.sessions).toHaveLength(9);
      expect(harness.store.focus?.activeSession).not.toBeNull();
      expect(new Set([...harness.store.sessions.keys()]).size).toBe(9);
    });

    it('rejects invalid work item ids and select before restore', async () => {
      const harness = createFocusHarness();

      await expect(harness.engine.select(makeSelectCommand(0))).rejects.toMatchObject({
        code: 'FOCUS_INVALID_WORK_ITEM',
      });
      await expect(harness.engine.select(makeSelectCommand(-1))).rejects.toMatchObject({
        code: 'FOCUS_INVALID_WORK_ITEM',
      });
      await expect(harness.engine.select(makeSelectCommand(1))).rejects.toMatchObject({
        code: 'FOCUS_NOT_RESTORED',
      });
    });

    it('rejects select after shutdown', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.shutdown();

      await expect(harness.engine.select(makeSelectCommand(1))).rejects.toMatchObject({
        code: 'FOCUS_ENGINE_CLOSED',
      });
    });

    it('uses monotonic time when the wall clock jumps', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.clock.advanceMono(5000);
      harness.clock.advanceWall(-3_600_000);

      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(5000);
    });
  });

  describe('suspend and resume', () => {
    it('freezes the timer and stops ticks while suspended', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      const ticks: FocusTick[] = [];
      harness.engine.on('tick', (tick) => ticks.push(tick));

      await harness.engine.suspend();
      const snapshot = harness.engine.snapshot();

      expect(snapshot.focus?.elapsedMs).toBe(5000);
      expect(snapshot.focus?.suspended).toBe(true);
      expect(harness.timers.pendingCount).toBe(0);
      expect(harness.store.commits.at(-1)?.reason).toBe('suspend');
      expect(harness.store.focus?.checkpoint).toMatchObject({
        elapsedMs: 5000,
        suspended: true,
      });

      harness.advance(10_000);
      expect(ticks).toHaveLength(0);
      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(5000);
    });

    it('resumes in a new segment and restarts ticks', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);
      await harness.engine.suspend();
      harness.advance(10_000);

      const ticks: FocusTick[] = [];
      harness.engine.on('tick', (tick) => ticks.push(tick));

      await harness.engine.resume();
      harness.advance(3000);

      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(8000);
      expect(harness.store.commits.at(-1)?.reason).toBe('resume');
      expect(ticks.length).toBeGreaterThan(0);
    });

    it('is idempotent for repeated suspend and warns on resume without suspend', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      const warnings: FocusWarning[] = [];
      harness.engine.on('warning', (warning) => warnings.push(warning));

      await harness.engine.suspend();
      const commitsAfterSuspend = harness.store.commits.length;
      await harness.engine.suspend();
      expect(harness.store.commits.length).toBe(commitsAfterSuspend);

      await harness.engine.resume();
      const commitsAfterResume = harness.store.commits.length;
      await harness.engine.resume();

      expect(harness.store.commits.length).toBe(commitsAfterResume);
      expect(warnings.some((warning) => warning.code === 'FOCUS_CLOCK_ANOMALY')).toBe(true);
    });
  });

  describe('checkpoint and ticks', () => {
    it('emits ticks and writes a periodic checkpoint', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      const ticks: FocusTick[] = [];
      harness.engine.on('tick', (tick) => ticks.push(tick));

      harness.advance(3000);
      expect(ticks).toHaveLength(3);
      expect(ticks.at(-1)).toMatchObject({ workItemId: 1234, elapsedMs: 3000, totalMs: 3000 });

      harness.advance(27_000);
      await vi.waitFor(() => {
        expect(harness.store.commits.some((commit) => commit.reason === 'checkpoint')).toBe(true);
      });
      expect(harness.store.focus?.checkpoint).toMatchObject({
        elapsedMs: 30_000,
        suspended: false,
      });
    });

    it('logs a clock anomaly when the tick gap is too large', async () => {
      const harness = createFocusHarness({ timings: { tickGapWarnMs: 2000 } });
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.advance(1000);
      harness.clock.advanceMono(5000);
      harness.timers.advance(1000);

      expect(harness.logger.records.some((entry) => entry.event === 'focus.clock.anomaly')).toBe(
        true,
      );
    });
  });

  describe('shutdown', () => {
    it('ends the session with app-exit and preserves the focus', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      const selected = await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      const result = await harness.engine.shutdown();

      expect(result).toMatchObject({
        endedSessionId: selected.snapshot.focus?.sessionId,
        durationMs: 5000,
        persisted: true,
      });
      expect(harness.store.sessions.get(selected.snapshot.focus!.sessionId)).toMatchObject({
        endReason: 'app-exit',
        durationMs: 5000,
      });
      expect(harness.store.focus).toMatchObject({
        workItemId: 1234,
        activeSession: null,
        checkpoint: null,
      });
      expect(harness.timers.pendingCount).toBe(0);
    });

    it('is idempotent', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      const first = await harness.engine.shutdown();
      const second = await harness.engine.shutdown();

      expect(second).toEqual(first);
    });

    it('returns persisted=false when the shutdown commit exceeds the budget', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      const selected = await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      harness.store.delayNext = true;
      const shutdown = harness.engine.shutdown();
      await Promise.resolve();
      await Promise.resolve();
      harness.timers.advance(2000);

      const result = await shutdown;
      expect(result).toMatchObject({
        endedSessionId: selected.snapshot.focus?.sessionId,
        durationMs: 5000,
        persisted: false,
      });
      expect(harness.store.commits.at(-1)?.reason).toBe('shutdown');

      harness.store.flushPending();
      await vi.waitFor(() => {
        expect(harness.store.focus?.activeSession).toBeNull();
      });
    });
  });

  describe('scope change', () => {
    it('ends the session and clears the focus durably', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      const selected = await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      const result = await harness.engine.clearForScopeChange();

      expect(result).toMatchObject({ cleared: true, persisted: true });
      expect(harness.store.focus).toBeNull();
      expect(harness.store.sessions.get(selected.snapshot.focus!.sessionId)).toMatchObject({
        endReason: 'scope-change',
        durationMs: 5000,
      });
      expect(harness.engine.snapshot().focus).toBeNull();
      expect(harness.engine.totalsFor([1234])).toEqual([{ workItemId: 1234, totalMs: 5000 }]);
    });

    it('is a no-op when there is no focus', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const result = await harness.engine.clearForScopeChange();

      expect(result).toEqual({ cleared: true, persisted: true });
      expect(harness.store.commits).toHaveLength(0);
    });

    it('restores the focus when state.json was not written', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      const selected = await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      harness.store.failNext = true;
      const result = await harness.engine.clearForScopeChange();

      expect(result.cleared).toBe(false);
      expect(result.persisted).toBe(false);
      expect(harness.engine.snapshot().focus).toMatchObject({
        workItemId: 1234,
        sessionId: selected.snapshot.focus?.sessionId,
      });
      harness.advance(1000);
      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(6000);
    });

    it('allows the scope change when only the session append is pending', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      harness.store.appendFailsNext = true;
      const result = await harness.engine.clearForScopeChange();

      expect(result).toMatchObject({ cleared: true, persisted: false });
      expect(harness.store.focus).toBeNull();
      expect(harness.store.sessions).toHaveLength(0);
      expect(harness.store.commits.at(-1)).toMatchObject({
        focus: null,
        reason: 'scope-change',
        appendSessions: [expect.objectContaining({ endReason: 'scope-change' })],
      });
      expect(harness.engine.totalsFor([1234])).toEqual([{ workItemId: 1234, totalMs: 5000 }]);
    });
  });

  describe('store degradation', () => {
    it('keeps the timer running in read-only mode and emits one warning', async () => {
      const harness = createFocusHarness({ mode: 'read-only' });
      await restoreHarness(harness);

      const warnings: FocusWarning[] = [];
      harness.engine.on('warning', (warning) => warnings.push(warning));

      const first = await harness.engine.select(makeSelectCommand(1234, 'cmd-1'));
      const second = await harness.engine.select(makeSelectCommand(5678, 'cmd-2'));
      const noop = await harness.engine.select(makeSelectCommand(5678, 'cmd-3'));

      expect(first.persistence).toBe('read-only');
      expect(second.persistence).toBe('read-only');
      expect(noop.persistence).toBe('read-only');
      expect(warnings.filter((warning) => warning.code === 'FOCUS_STORE_READ_ONLY')).toHaveLength(
        1,
      );

      await harness.engine.suspend();
      await harness.engine.resume();

      harness.advance(1000);
      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(1000);
    });

    it('returns pending when the commit exceeds the select budget', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      harness.store.delayNext = true;
      const selectPromise = harness.engine.select(makeSelectCommand(1234));
      await Promise.resolve();
      await Promise.resolve();
      harness.clock.advanceMono(250);
      harness.timers.advance(200);

      const result = await selectPromise;
      expect(result.changed).toBe(true);
      expect(result.persistence).toBe('pending');
      expect(harness.logger.records.some((entry) => entry.event === 'focus.select.slow')).toBe(
        true,
      );

      harness.store.flushPending();
      await vi.waitFor(() => {
        expect(harness.store.focus?.workItemId).toBe(1234);
      });
      expect(harness.store.commits.at(-1)?.reason).toBe('select');
    });
  });

  describe('totals, listeners and privacy', () => {
    it('validates totals input and includes the active session', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);

      expect(harness.engine.totalsFor([1234, 5678, 9999])).toEqual([
        { workItemId: 1234, totalMs: 5000 },
        { workItemId: 5678, totalMs: 0 },
        { workItemId: 9999, totalMs: 0 },
      ]);
      expect(() => harness.engine.totalsFor([1, 1])).toThrow(
        'A lista contém workItemIds duplicados.',
      );
      expect(() => harness.engine.totalsFor([0])).toThrow('A lista contém um workItemId inválido.');
    });

    it('isolates a failing listener', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      harness.engine.on('snapshot', () => {
        throw new Error('listener boom');
      });
      const ticks: FocusTick[] = [];
      harness.engine.on('tick', (tick) => ticks.push(tick));

      const result = await harness.engine.select(makeSelectCommand(1234));
      harness.advance(2000);

      expect(result.changed).toBe(true);
      expect(ticks.length).toBeGreaterThan(0);
      expect(harness.logger.records.some((entry) => entry.event === 'focus.listener.failed')).toBe(
        true,
      );
    });

    it('never logs work item content or secrets', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);
      await harness.engine.checkpoint();
      await harness.engine.suspend();
      await harness.engine.resume();
      await harness.engine.shutdown();

      const serialized = JSON.stringify(harness.logger.records);
      for (const forbidden of ['title', 'description', 'acceptance', 'pat']) {
        expect(serialized.toLowerCase()).not.toContain(forbidden);
      }
    });

    it('logs monotonic clock anomalies from session clocks', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness, {
        focus: makePersistedFocus({ workItemId: 1234 }),
      });

      harness.clock.advanceMono(-100);
      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(0);

      await harness.engine.select(makeSelectCommand(5678));
      harness.clock.advanceMono(-100);
      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(0);

      expect(
        harness.logger.records.filter((entry) => entry.event === 'focus.clock.anomaly').length,
      ).toBeGreaterThanOrEqual(2);
    });

    it('measures 24 hours and 48 hours with suspension', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.clock.advanceMono(86_400_000);
      expect(harness.engine.snapshot().focus?.elapsedMs).toBe(86_400_000);

      const longHarness = createFocusHarness();
      await restoreHarness(longHarness);
      await longHarness.engine.select(makeSelectCommand(1234));
      longHarness.clock.advanceMono(16 * 60 * 60 * 1000);
      await longHarness.engine.suspend();
      longHarness.clock.advanceMono(8 * 60 * 60 * 1000);
      await longHarness.engine.resume();
      longHarness.clock.advanceMono(24 * 60 * 60 * 1000);

      expect(longHarness.engine.snapshot().focus?.elapsedMs).toBe(40 * 60 * 60 * 1000);
    });
  });

  describe('snapshot events', () => {
    it('publishes snapshots with increasing revisions', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const snapshots: FocusSnapshot[] = [];
      harness.engine.on('snapshot', (snapshot) => snapshots.push(snapshot));

      await harness.engine.select(makeSelectCommand(1234));
      await harness.engine.suspend();
      await harness.engine.resume();

      expect(snapshots.length).toBeGreaterThanOrEqual(3);
      for (let index = 1; index < snapshots.length; index += 1) {
        expect(snapshots[index]!.revision).toBeGreaterThan(snapshots[index - 1]!.revision);
      }
    });

    it('allows disposing a listener', async () => {
      const harness = createFocusHarness();
      const snapshots: FocusSnapshot[] = [];
      const subscription = harness.engine.on('snapshot', (snapshot) => snapshots.push(snapshot));

      await restoreHarness(harness);
      const beforeDispose = snapshots.length;
      subscription.dispose();

      await harness.engine.select(makeSelectCommand(1234));
      expect(snapshots.length).toBe(beforeDispose);
    });
  });

  describe('lifecycle guards', () => {
    it('rejects commands while closing and after shutdown', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const shutdown = harness.engine.shutdown();

      await expect(harness.engine.restore(makeRestoreInput())).rejects.toMatchObject({
        code: 'FOCUS_ALREADY_RESTORED',
      });
      await expect(harness.engine.select(makeSelectCommand(1))).rejects.toMatchObject({
        code: 'FOCUS_ENGINE_CLOSED',
      });
      await expect(harness.engine.clearForScopeChange()).rejects.toMatchObject({
        code: 'FOCUS_ENGINE_CLOSED',
      });

      await harness.engine.suspend();
      await harness.engine.resume();
      await harness.engine.checkpoint();
      await shutdown;

      await expect(harness.engine.clearForScopeChange()).rejects.toMatchObject({
        code: 'FOCUS_ENGINE_CLOSED',
      });
    });

    it('rejects restore while closing before the first restore', async () => {
      const harness = createFocusHarness();
      const shutdown = harness.engine.shutdown();

      await expect(harness.engine.restore(makeRestoreInput())).rejects.toMatchObject({
        code: 'FOCUS_SHUTTING_DOWN',
      });
      await shutdown;
    });

    it('rejects select while shutdown is in flight', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      const shutdown = harness.engine.shutdown();
      const clear = harness.engine.clearForScopeChange();

      await expect(clear).rejects.toMatchObject({ code: 'FOCUS_SHUTTING_DOWN' });
      await expect(harness.engine.select(makeSelectCommand(5678))).rejects.toMatchObject({
        code: 'FOCUS_SHUTTING_DOWN',
      });
      await shutdown;
    });

    it('returns the same in-flight shutdown promise', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      const [first, second] = await Promise.all([
        harness.engine.shutdown(),
        harness.engine.shutdown(),
      ]);

      expect(second).toEqual(first);
    });

    it('rejects clearForScopeChange before restore', async () => {
      const harness = createFocusHarness();

      await expect(harness.engine.clearForScopeChange()).rejects.toMatchObject({
        code: 'FOCUS_NOT_RESTORED',
      });
    });

    it('rejects a totals list larger than 1000 ids', () => {
      const harness = createFocusHarness();
      const ids = Array.from({ length: 1001 }, (_, index) => index + 1);

      expect(() => harness.engine.totalsFor(ids)).toThrow('A lista de work items excede 1000 IDs.');
    });
  });

  describe('no-focus and failure paths', () => {
    it('no-ops suspend, resume and checkpoint without an active session', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);

      await expect(harness.engine.suspend()).resolves.toBeUndefined();
      await expect(harness.engine.resume()).resolves.toBeUndefined();
      await expect(harness.engine.checkpoint()).resolves.toBeUndefined();

      expect(harness.logger.records.some((entry) => entry.event === 'focus.suspend.noop')).toBe(
        true,
      );
      expect(harness.logger.records.some((entry) => entry.event === 'focus.resume.noop')).toBe(
        true,
      );
    });

    it('emits a checkpoint warning when a commit fails', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      const warnings: FocusWarning[] = [];
      harness.engine.on('warning', (warning) => warnings.push(warning));
      harness.store.failNext = true;

      await harness.engine.checkpoint();

      expect(warnings.some((warning) => warning.code === 'FOCUS_CHECKPOINT_FAILED')).toBe(true);
      expect(
        harness.logger.records.some((entry) => entry.event === 'focus.checkpoint.failed'),
      ).toBe(true);
    });

    it('uses the generic failure code when the store omits a warning', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.store.failNext = true;
      harness.store.noWarningFailure = true;

      await harness.engine.checkpoint();

      const failed = harness.logger.records.find(
        (entry) => entry.event === 'focus.checkpoint.failed',
      );
      expect(failed?.fields.code).toBe('STORE_WRITE_FAILED');
    });

    it('logs pending when a checkpoint exceeds its budget', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.store.delayNext = true;
      const checkpoint = harness.engine.checkpoint();
      await Promise.resolve();
      await Promise.resolve();
      harness.timers.advance(500);

      await checkpoint;
      const failed = harness.logger.records.find(
        (entry) => entry.event === 'focus.checkpoint.failed',
      );
      expect(failed?.fields.code).toBe('FOCUS_COMMIT_PENDING');
      harness.store.flushPending();
    });

    it('converts a store rejection into a pending selection', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      const warnings: FocusWarning[] = [];
      harness.engine.on('warning', (warning) => warnings.push(warning));

      harness.store.throwNext = true;
      harness.store.throwValue = 'store boom';

      const result = await harness.engine.select(makeSelectCommand(5678));

      expect(result.persistence).toBe('pending');
      expect(warnings.some((warning) => warning.code === 'FOCUS_CHECKPOINT_FAILED')).toBe(true);
    });
  });

  describe('scope change failures', () => {
    it('does not restart timers when reverting a suspended focus', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));
      harness.advance(5000);
      await harness.engine.suspend();

      harness.store.failNext = true;
      const result = await harness.engine.clearForScopeChange();

      expect(result.cleared).toBe(false);
      expect(harness.engine.snapshot().focus?.suspended).toBe(true);
      expect(harness.timers.pendingCount).toBe(0);
    });

    it('converts a store rejection into cleared=false', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.store.throwNext = true;
      harness.store.throwValue = 'clear boom';
      const result = await harness.engine.clearForScopeChange();

      expect(result.cleared).toBe(false);
      expect(result.warning?.code).toBe('STORE_WRITE_FAILED');
    });

    it('logs the generic code when a failed scope change has no store warning', async () => {
      const harness = createFocusHarness();
      await restoreHarness(harness);
      await harness.engine.select(makeSelectCommand(1234));

      harness.store.failNext = true;
      harness.store.noWarningFailure = true;
      const result = await harness.engine.clearForScopeChange();

      expect(result.cleared).toBe(false);
      const reverted = harness.logger.records.find(
        (entry) => entry.event === 'focus.scope_change.reverted',
      );
      expect(reverted?.fields.code).toBe('STORE_WRITE_FAILED');
    });
  });
});
