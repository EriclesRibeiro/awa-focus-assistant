import { describe, expect, it } from 'vitest';
import type { FocusSnapshot, FocusWarning, SessionStartedEvent } from '@shared/domain/focus';
import {
  START_UTC,
  createFocusHarness,
  makeActiveSession,
  makeCheckpoint,
  makePersistedFocus,
  makeRestoreInput,
  makeSession,
} from '../../../tests/focus/helpers/fixtures';

describe('FocusEngine restore', () => {
  it('publishes an empty snapshot when there is no persisted focus', async () => {
    const harness = createFocusHarness();

    const result = await harness.engine.restore(makeRestoreInput());

    expect(result).toEqual({
      restoredWorkItemId: null,
      startedSessionId: null,
      recoveredCrash: false,
      synthesizedSessionId: null,
      discardedMs: 0,
    });
    expect(harness.engine.snapshot()).toMatchObject({
      revision: 1,
      focus: null,
      updatedAtUtc: START_UTC,
    });
    expect(harness.store.commits).toHaveLength(0);
    expect(harness.timers.pendingCount).toBe(0);
  });

  it('starts a session for a persisted focus without an active session', async () => {
    const harness = createFocusHarness();
    const started: SessionStartedEvent[] = [];
    const snapshots: FocusSnapshot[] = [];
    harness.engine.on('sessionStarted', (event) => started.push(event));
    harness.engine.on('snapshot', (snapshot) => snapshots.push(snapshot));

    const result = await harness.engine.restore(
      makeRestoreInput({
        focus: makePersistedFocus({ workItemId: 1234 }),
      }),
    );

    expect(result.restoredWorkItemId).toBe(1234);
    expect(result.startedSessionId).not.toBeNull();
    expect(result.recoveredCrash).toBe(false);
    expect(result.synthesizedSessionId).toBeNull();
    expect(result.discardedMs).toBe(0);
    expect(started).toEqual([
      expect.objectContaining({
        sessionId: result.startedSessionId,
        workItemId: 1234,
        cause: 'restore',
      }),
    ]);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.focus).toMatchObject({ workItemId: 1234, elapsedMs: 0, totalMs: 0 });
    expect(harness.store.focus?.activeSession?.id).toBe(result.startedSessionId);
    expect(harness.store.focus?.checkpoint?.sessionId).toBe(result.startedSessionId);
    expect(harness.store.commits.at(-1)?.reason).toBe('recovery');
    expect(harness.timers.pendingCount).toBe(2);
  });

  it('synthesizes a crash-recovery session from a valid checkpoint', async () => {
    const harness = createFocusHarness();
    const active = makeActiveSession({ workItemId: 1234, startedAtUtc: START_UTC });
    const checkpoint = makeCheckpoint({
      sessionId: active.id,
      workItemId: 1234,
      atUtc: '2026-11-20T12:15:00.000Z',
      elapsedMs: 900_000,
    });
    const focus = makePersistedFocus({ workItemId: 1234, activeSession: active, checkpoint });

    const result = await harness.engine.restore(makeRestoreInput({ focus }));

    expect(result).toMatchObject({
      restoredWorkItemId: 1234,
      recoveredCrash: true,
      synthesizedSessionId: active.id,
      discardedMs: 0,
    });
    expect(harness.store.sessions.get(active.id)).toMatchObject({
      workItemId: 1234,
      endedAtUtc: checkpoint.atUtc,
      durationMs: checkpoint.elapsedMs,
      endReason: 'crash-recovery',
    });
    expect(harness.store.sessions.get(active.id)?.id).toBe(active.id);
    expect(harness.engine.totalsFor([1234])).toEqual([{ workItemId: 1234, totalMs: 900_000 }]);
    expect(harness.store.focus?.activeSession?.id).toBe(result.startedSessionId);
    expect(harness.store.focus?.checkpoint?.elapsedMs).toBe(0);
    expect(harness.store.commits.at(-1)?.appendSessions).toEqual([
      expect.objectContaining({ id: active.id, endReason: 'crash-recovery' }),
    ]);
  });

  it('discards a crash session shorter than one second', async () => {
    const harness = createFocusHarness();
    const active = makeActiveSession({ workItemId: 1234 });
    const checkpoint = makeCheckpoint({
      sessionId: active.id,
      workItemId: 1234,
      elapsedMs: 0,
    });
    const focus = makePersistedFocus({ workItemId: 1234, activeSession: active, checkpoint });
    const warnings: FocusWarning[] = [];
    harness.engine.on('warning', (warning) => warnings.push(warning));

    const result = await harness.engine.restore(makeRestoreInput({ focus }));

    expect(result).toMatchObject({
      recoveredCrash: true,
      synthesizedSessionId: null,
      discardedMs: 0,
    });
    expect(harness.store.sessions).toHaveLength(0);
    expect(warnings.some((warning) => warning.code === 'FOCUS_SESSION_DISCARDED')).toBe(true);
    expect(harness.store.focus?.activeSession?.id).toBe(result.startedSessionId);
  });

  it('discards a checkpoint from another session and logs a repair', async () => {
    const harness = createFocusHarness();
    const active = makeActiveSession({ workItemId: 1234 });
    const checkpoint = makeCheckpoint({
      sessionId: 'another-session',
      workItemId: 1234,
      elapsedMs: 20_000,
    });
    const focus = makePersistedFocus({ workItemId: 1234, activeSession: active, checkpoint });
    const warnings: FocusWarning[] = [];
    harness.engine.on('warning', (warning) => warnings.push(warning));

    const result = await harness.engine.restore(makeRestoreInput({ focus }));

    expect(result).toMatchObject({
      recoveredCrash: true,
      synthesizedSessionId: null,
      discardedMs: 20_000,
    });
    expect(harness.store.sessions).toHaveLength(0);
    expect(warnings.some((warning) => warning.code === 'FOCUS_RECOVERY_REPAIRED')).toBe(true);
    expect(harness.logger.records.some((entry) => entry.event === 'focus.recovery.repaired')).toBe(
      true,
    );
  });

  it('does not duplicate a session that was already committed', async () => {
    const harness = createFocusHarness();
    const active = makeActiveSession({ workItemId: 1234 });
    const existing = makeSession({
      id: active.id,
      workItemId: 1234,
      durationMs: 30_000,
    });
    const focus = makePersistedFocus({
      workItemId: 1234,
      activeSession: active,
      checkpoint: makeCheckpoint({
        sessionId: active.id,
        workItemId: 1234,
        elapsedMs: 30_000,
      }),
    });
    harness.store.sessions.set(existing.id, existing);

    const result = await harness.engine.restore(makeRestoreInput({ focus, sessions: [existing] }));

    expect(result).toMatchObject({
      recoveredCrash: true,
      synthesizedSessionId: null,
      discardedMs: 0,
    });
    expect(harness.store.sessions.size).toBe(1);
    expect(harness.store.sessions.get(active.id)).toMatchObject({ durationMs: 30_000 });
    expect(harness.engine.totalsFor([1234])).toEqual([{ workItemId: 1234, totalMs: 30_000 }]);
  });

  it('preserves the focus when the active session belongs to another work item', async () => {
    const harness = createFocusHarness();
    const active = makeActiveSession({ workItemId: 5678 });
    const checkpoint = makeCheckpoint({
      sessionId: active.id,
      workItemId: 5678,
      elapsedMs: 900_000,
    });
    const focus = makePersistedFocus({ workItemId: 1234, activeSession: active, checkpoint });
    const warnings: FocusWarning[] = [];
    harness.engine.on('warning', (warning) => warnings.push(warning));

    const result = await harness.engine.restore(makeRestoreInput({ focus }));

    expect(result).toMatchObject({
      restoredWorkItemId: 1234,
      recoveredCrash: true,
      synthesizedSessionId: active.id,
    });
    expect(harness.store.sessions.get(active.id)).toMatchObject({
      workItemId: 5678,
      durationMs: 900_000,
      endReason: 'crash-recovery',
    });
    expect(harness.engine.totalsFor([1234, 5678])).toEqual([
      { workItemId: 1234, totalMs: 0 },
      { workItemId: 5678, totalMs: 900_000 },
    ]);
    expect(warnings.some((warning) => warning.code === 'FOCUS_RECOVERY_REPAIRED')).toBe(true);
    expect(harness.store.focus?.workItemId).toBe(1234);
  });

  it('discards an active session without a checkpoint', async () => {
    const harness = createFocusHarness();
    const active = makeActiveSession({ workItemId: 1234 });
    const focus = makePersistedFocus({
      workItemId: 1234,
      activeSession: active,
      checkpoint: null,
    });
    const warnings: FocusWarning[] = [];
    harness.engine.on('warning', (warning) => warnings.push(warning));

    const result = await harness.engine.restore(makeRestoreInput({ focus }));

    expect(result).toMatchObject({
      recoveredCrash: true,
      synthesizedSessionId: null,
      discardedMs: 0,
    });
    expect(harness.store.sessions).toHaveLength(0);
    expect(warnings.some((warning) => warning.code === 'FOCUS_RECOVERY_REPAIRED')).toBe(true);
  });

  it('clears a checkpoint without an active session and starts a new session', async () => {
    const harness = createFocusHarness();
    const checkpoint = makeCheckpoint({ workItemId: 1234, elapsedMs: 10_000 });
    const focus = makePersistedFocus({ workItemId: 1234, checkpoint });
    const warnings: FocusWarning[] = [];
    harness.engine.on('warning', (warning) => warnings.push(warning));

    const result = await harness.engine.restore(makeRestoreInput({ focus }));

    expect(result).toMatchObject({
      restoredWorkItemId: 1234,
      recoveredCrash: false,
      synthesizedSessionId: null,
      discardedMs: 0,
    });
    expect(harness.store.sessions).toHaveLength(0);
    expect(warnings.some((warning) => warning.code === 'FOCUS_RECOVERY_REPAIRED')).toBe(true);
    expect(harness.store.focus?.checkpoint?.sessionId).toBe(result.startedSessionId);
  });

  it('starts in read-only mode with a warning', async () => {
    const harness = createFocusHarness({ mode: 'read-only' });
    const warnings: FocusWarning[] = [];
    harness.engine.on('warning', (warning) => warnings.push(warning));

    const result = await harness.engine.restore(
      makeRestoreInput({
        focus: makePersistedFocus({ workItemId: 1234 }),
        storeMode: 'read-only',
      }),
    );

    expect(result.restoredWorkItemId).toBe(1234);
    expect(harness.store.commits.at(-1)?.reason).toBe('recovery');
    expect(warnings.some((warning) => warning.code === 'FOCUS_STORE_READ_ONLY')).toBe(true);
    expect(harness.engine.snapshot().focus?.workItemId).toBe(1234);
  });

  it('logs store warnings received from persistence', async () => {
    const harness = createFocusHarness();

    await harness.engine.restore(
      makeRestoreInput({
        warnings: [
          {
            code: 'STORE_BACKUP_USED',
            severity: 'warn',
            atUtc: START_UTC,
            file: 'state',
            detail: 'recovered from backup',
          },
        ],
      }),
    );

    expect(
      harness.logger.records.some(
        (entry) =>
          entry.event === 'focus.store.warning' && entry.fields.code === 'STORE_BACKUP_USED',
      ),
    ).toBe(true);
  });

  it('rejects a second restore', async () => {
    const harness = createFocusHarness();
    await harness.engine.restore(makeRestoreInput());

    await expect(harness.engine.restore(makeRestoreInput())).rejects.toMatchObject({
      code: 'FOCUS_ALREADY_RESTORED',
    });
  });
});
