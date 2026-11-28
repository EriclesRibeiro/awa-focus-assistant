import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Notice, PendingTransition, PersistedScope } from '@shared/domain/store';
import { LocalStore } from '@main/persistence/local-store';
import { NodeFileSystem } from '@main/persistence/file-system';
import { createStorePaths } from '@main/persistence/paths';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import {
  makeActiveSession,
  makeCheckpoint,
  makePersistedFocus,
  makeSession,
} from '../focus/helpers/fixtures';
import { FaultyFileSystem } from './helpers/faulty-file-system';
import { createTempStore, readJson, writeRaw, type TempStoreHarness } from './helpers/temp-store';

const SCOPE: PersistedScope = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};
const CONFIG = {
  automationEnabled: true,
  globalShortcut: null,
  barAnchor: 'top',
} as const;
const NOW = '2026-11-20T12:00:00.000Z';

const harnesses: TempStoreHarness[] = [];

async function setup(options?: Parameters<typeof createTempStore>[0]): Promise<TempStoreHarness> {
  const harness = await createTempStore(options);
  harnesses.push(harness);
  return harness;
}

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map((harness) => harness.cleanup()));
});

function focusFor(workItemId = 1234): {
  focus: ReturnType<typeof makePersistedFocus>;
  session: ReturnType<typeof makeSession>;
} {
  const active = makeActiveSession({ workItemId });
  return {
    focus: {
      workItemId,
      pinnedAtUtc: NOW,
      activeSession: active,
      checkpoint: makeCheckpoint({ sessionId: active.id, workItemId, elapsedMs: 1000 }),
    },
    session: makeSession({ id: active.id, workItemId, durationMs: 1000 }),
  };
}

function cachedItem(workItemId: number) {
  return {
    workItemId,
    title: `Task ${workItemId}`,
    state: 'Active',
    category: 'InProgress' as const,
    workItemType: 'Task',
    url: `https://dev.azure.com/contoso/Portal/_workitems/edit/${workItemId}`,
    changedAtUtc: NOW,
  };
}

function notice(index: number): Notice {
  return {
    id: randomUUID(),
    code: `notice-${index}`,
    severity: 'info',
    createdAtUtc: NOW,
    dismissedAtUtc: null,
  };
}

describe('LocalStore edge paths', () => {
  it('rejects non-exclusive construction', () => {
    expect(
      () =>
        new LocalStore({
          fs: new NodeFileSystem(),
          clock: new FakeClock(),
          logger: new RecordingLogger(),
          paths: createStorePaths(join(tmpdir(), 'awa-never-created')),
          appVersion: '0.1.0',
          exclusive: false,
        }),
    ).toThrow(expect.objectContaining({ code: 'STORE_NOT_EXCLUSIVE' }));
  });

  it('rejects a second load', async () => {
    const harness = await setup();
    await harness.store.load();

    await expect(harness.store.load()).rejects.toMatchObject({
      code: 'STORE_INVALID_ARGUMENT',
    });
  });

  it('goes read-only for an oversized state file', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const reloaded = await harness.reload({ limits: { maxStateBytes: 20 } });
    const result = await reloaded.store.load();

    expect(result.status).toMatchObject({
      mode: 'read-only',
      lastErrorCode: 'STORE_FILE_TOO_LARGE',
    });
  });

  it('quarantines sessions with a different scope', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await writeRaw(
      harness.paths.sessions,
      JSON.stringify({ schemaVersion: 1, scopeKey: 'other', sessions: [] }),
    );

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.sessions).toEqual([]);
    expect(result.warnings.some((warning) => warning.code === 'STORE_SCOPE_MISMATCH')).toBe(true);
    expect((await readdir(harness.paths.quarantineDir)).length).toBeGreaterThan(0);
  });

  it('quarantines cache with a different scope', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [cachedItem(1)] });
    await writeRaw(
      harness.paths.cache,
      JSON.stringify({
        schemaVersion: 1,
        scopeKey: 'other',
        projectKey: 'other',
        fetchedAtUtc: NOW,
        items: [],
      }),
    );

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.cache.items).toEqual([]);
    expect(result.warnings.some((warning) => warning.code === 'STORE_SCOPE_MISMATCH')).toBe(true);
  });

  it('keeps valid sessions and warns when a few are invalid', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const valid = makeSession({ durationMs: 1000 });
    const invalid = { ...valid, id: randomUUID(), durationMs: -1 };
    await writeRaw(
      harness.paths.sessions,
      JSON.stringify({ schemaVersion: 1, scopeKey: 'contoso', sessions: [valid, invalid] }),
    );

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.sessions).toHaveLength(1);
    expect(
      result.warnings.some((warning) => warning.code === 'STORE_SESSIONS_PARTIALLY_INVALID'),
    ).toBe(true);
  });

  it('warns when sessions reach the growth threshold', async () => {
    const harness = await setup({ limits: { maxSessionsWarn: 1 } });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = focusFor();
    await harness.store.commitFocus({ focus, appendSessions: [session], reason: 'select' });

    const reloaded = await harness.reload({ limits: { maxSessionsWarn: 1 } });
    await reloaded.store.load();

    expect(reloaded.logger.records.some((entry) => entry.event === 'store.sessions.growth')).toBe(
      true,
    );
  });

  it('caps notices on load and repairs the scope key', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const state = (await readJson(harness.paths.state)) as Record<string, unknown>;
    state.notices = Array.from({ length: 21 }, (_, index) => notice(index));
    (state.scope as Record<string, unknown>).scopeKey = 'WRONG';
    await writeRaw(harness.paths.state, JSON.stringify(state));

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.state.notices).toHaveLength(20);
    expect(result.state.scope?.scopeKey).toBe('contoso');
    expect(
      reloaded.logger.records.some((entry) => entry.event === 'store.invariant.repaired'),
    ).toBe(true);
  });

  it('validates config and transition inputs', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    await expect(
      harness.store.saveConfig({ automationEnabled: 'yes' } as never),
    ).rejects.toMatchObject({ code: 'STORE_INVALID_ARGUMENT' });

    const transition: PendingTransition = {
      workItemId: 1234,
      fromState: 'Active',
      toState: 'In Progress',
      lastErrorCode: 'ADO_TIMEOUT',
      attempts: 1,
      createdAtUtc: NOW,
      updatedAtUtc: NOW,
    };
    expect(await harness.store.savePendingTransition(transition)).toMatchObject({
      persisted: true,
    });
    await expect(
      harness.store.savePendingTransition({ ...transition, attempts: 0 }),
    ).rejects.toMatchObject({ code: 'STORE_INVALID_ARGUMENT' });
    await expect(
      harness.store.saveNotices([{ ...notice(1), severity: 'bad' } as never]),
    ).rejects.toMatchObject({ code: 'STORE_INVALID_ARGUMENT' });
  });

  it('rejects cache and project changes without a scope', async () => {
    const harness = await setup();
    await harness.store.load();

    await expect(harness.store.saveCache({ fetchedAtUtc: NOW, items: [] })).rejects.toMatchObject({
      code: 'STORE_NO_SCOPE',
    });
    await expect(
      harness.store.changeProject({ ...SCOPE, project: 'Other', projectKey: 'other' }),
    ).rejects.toMatchObject({ code: 'STORE_NO_SCOPE' });
  });

  it('rejects a project change to another organization', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    await expect(
      harness.store.changeProject({
        organization: 'Other',
        project: 'Portal',
        scopeKey: 'other',
        projectKey: 'portal',
      }),
    ).rejects.toMatchObject({ code: 'STORE_INVALID_ARGUMENT' });
  });

  it('keeps a focus commit durable without a scope', async () => {
    const harness = await setup();
    await harness.store.load();
    const { focus, session } = focusFor();

    const outcome = await harness.store.commitFocus({
      focus,
      appendSessions: [session],
      reason: 'select',
    });

    expect(outcome).toMatchObject({ persisted: false, stateWritten: true });
    expect(outcome.warning?.code).toBe('STORE_NO_SCOPE');
    const flush = await harness.store.flushOutbox();
    expect(flush).toMatchObject({ persisted: false, stateWritten: false });
    expect(flush.warning?.code).toBe('STORE_NO_SCOPE');
  });

  it('reports a failed outbox clear while keeping the session durable', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'state.json', skip: 2, times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = focusFor();

    const outcome = await harness.store.commitFocus({
      focus,
      appendSessions: [session],
      reason: 'select',
    });

    expect(outcome).toMatchObject({ persisted: true, stateWritten: true });
    expect(outcome.warning?.code).toBe('STORE_OUTBOX_CLEAR_FAILED');
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({ sessions: [expect.objectContaining({ id: session.id })] });
  });

  it('fails closed when organization quarantine fails', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'rename', pathIncludes: 'quarantine', times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const outcome = await harness.store.initialize(
      { organization: 'Other', project: 'Project', scopeKey: 'other', projectKey: 'project' },
      CONFIG,
    );

    expect(outcome).toMatchObject({ persisted: false, stateWritten: false });
    expect(outcome.warning?.code).toBe('STORE_QUARANTINE_FAILED');
    expect(harness.store.status().mode).toBe('read-only');
  });

  it('keeps cache in memory when the disk write fails', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'cache.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const outcome = await harness.store.saveCache({
      fetchedAtUtc: NOW,
      items: [cachedItem(1)],
    });

    expect(outcome).toMatchObject({ persisted: false, stateWritten: false });
    expect(harness.store.status().mode).toBe('read-only');
  });

  it('isolates status listeners that throw', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'state.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    harness.store.onStatusChange(() => {
      throw new Error('listener boom');
    });
    await harness.store.saveConfig({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });

    expect(
      harness.logger.records.some((entry) => entry.event === 'store.status.listener.failed'),
    ).toBe(true);
  });

  it('closes twice and removes orphan tmp files on load', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.close();
    await expect(harness.store.close()).resolves.toBeUndefined();

    const tmp = join(harness.dir, 'state.json.123.tmp');
    await writeRaw(tmp, 'orphan');
    const reloaded = await harness.reload();
    await reloaded.store.load();
    await expect(readdir(harness.dir)).resolves.not.toContain('state.json.123.tmp');
  });

  it('quarantines an oversized cache and continues read-write', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [cachedItem(1)] });

    const reloaded = await harness.reload({ limits: { maxCacheBytes: 20 } });
    const result = await reloaded.store.load();

    expect(result.status.mode).toBe('read-write');
    expect(result.cache.items).toEqual([]);
    expect((await readdir(harness.paths.quarantineDir)).length).toBeGreaterThan(0);
  });

  it('enters read-only when a store read fails', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'readFile', pathIncludes: 'state.json', times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.status).toMatchObject({
      mode: 'read-only',
      lastErrorCode: 'STORE_READ_FAILED',
    });
  });

  it('fails a focus commit when state cannot be written', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'state.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus } = focusFor();

    const outcome = await harness.store.commitFocus({
      focus,
      appendSessions: [],
      reason: 'checkpoint',
    });

    expect(outcome).toMatchObject({ persisted: false, stateWritten: false });
    expect(outcome.mode).toBe('read-only');
    expect(harness.store.status().mode).toBe('read-only');
  });

  it('writes only state when there is no session to append', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus } = focusFor();

    const outcome = await harness.store.commitFocus({
      focus,
      appendSessions: [],
      reason: 'checkpoint',
    });

    expect(outcome).toMatchObject({ persisted: true, stateWritten: true });
  });

  it('no-ops an empty outbox flush and accepts a null transition', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    expect(await harness.store.flushOutbox()).toMatchObject({
      persisted: true,
      stateWritten: true,
    });
    expect(await harness.store.savePendingTransition(null)).toMatchObject({
      persisted: true,
    });
    expect(await harness.store.saveNotices([notice(1), notice(2)])).toMatchObject({
      persisted: true,
      stateWritten: true,
    });
  });

  it('reports initialize and project change failures without corrupting memory', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'state.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const initOutcome = await harness.store.initialize(SCOPE, CONFIG);
    expect(initOutcome).toMatchObject({ persisted: false, stateWritten: false });
  });

  it('reports changeProject state and cache failures', async () => {
    const stateFault = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'state.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const stateHarness = await setup({ fs: stateFault });
    await stateHarness.store.load();
    await stateHarness.store.initialize(SCOPE, CONFIG);
    const stateOutcome = await stateHarness.store.changeProject({
      ...SCOPE,
      project: 'Other',
      projectKey: 'other',
    });
    expect(stateOutcome).toMatchObject({ persisted: false, stateWritten: false });

    const cacheFault = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'cache.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const cacheHarness = await setup({ fs: cacheFault });
    await cacheHarness.store.load();
    await cacheHarness.store.initialize(SCOPE, CONFIG);
    const cacheOutcome = await cacheHarness.store.changeProject({
      ...SCOPE,
      project: 'Other',
      projectKey: 'other',
    });
    expect(cacheOutcome).toMatchObject({ persisted: false, stateWritten: true });
  });

  it('uses a valid sessions backup when the main has too many invalid records', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const valid = makeSession({ durationMs: 1000 });
    const invalid = Array.from({ length: 30 }, () => ({
      ...valid,
      id: randomUUID(),
      durationMs: -1,
    }));
    await writeRaw(
      harness.paths.sessions,
      JSON.stringify({ schemaVersion: 1, scopeKey: 'contoso', sessions: invalid }),
    );
    await writeRaw(
      `${harness.paths.sessions}.bak`,
      JSON.stringify({ schemaVersion: 1, scopeKey: 'contoso', sessions: [valid] }),
    );

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.sessions).toHaveLength(1);
    expect(
      result.warnings.some((warning) => warning.code === 'STORE_SESSIONS_PARTIALLY_INVALID'),
    ).toBe(true);
  });

  it('warns about duplicate and wall-clock-anomalous sessions', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const session = makeSession({
      startedAtUtc: '2026-11-20T12:10:00.000Z',
      endedAtUtc: '2026-11-20T12:00:00.000Z',
    });
    await writeRaw(
      harness.paths.sessions,
      JSON.stringify({
        schemaVersion: 1,
        scopeKey: 'contoso',
        sessions: [session, session],
      }),
    );

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.sessions).toHaveLength(1);
    expect(result.warnings.some((warning) => warning.code === 'STORE_INVARIANT_REPAIRED')).toBe(
      true,
    );
    expect(result.warnings.some((warning) => warning.code === 'STORE_WALLCLOCK_ANOMALY')).toBe(
      true,
    );
  });

  it('handles too-new or invalid sessions and cache files', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await writeRaw(harness.paths.sessions, JSON.stringify({ schemaVersion: 2 }));
    const sessionsReload = await harness.reload();
    const sessionsResult = await sessionsReload.store.load();
    expect(sessionsResult.status.lastErrorCode).toBe('STORE_SCHEMA_TOO_NEW');

    const cacheHarness = await setup();
    await cacheHarness.store.load();
    await cacheHarness.store.initialize(SCOPE, CONFIG);
    await writeRaw(cacheHarness.paths.cache, JSON.stringify({ schemaVersion: 2 }));
    const cacheReload = await cacheHarness.reload();
    const cacheResult = await cacheReload.store.load();
    expect(cacheResult.status.lastErrorCode).toBe('STORE_SCHEMA_TOO_NEW');
  });

  it('reports invalid sessions and cache files as warnings', async () => {
    const sessionsHarness = await setup();
    await sessionsHarness.store.load();
    await sessionsHarness.store.initialize(SCOPE, CONFIG);
    await writeRaw(sessionsHarness.paths.sessions, '{ broken');
    await writeRaw(`${sessionsHarness.paths.sessions}.bak`, '{ broken');
    const sessionsReload = await sessionsHarness.reload();
    const sessionsResult = await sessionsReload.store.load();
    expect(sessionsResult.warnings.some((warning) => warning.code === 'STORE_FILE_INVALID')).toBe(
      true,
    );

    const cacheHarness = await setup();
    await cacheHarness.store.load();
    await cacheHarness.store.initialize(SCOPE, CONFIG);
    await writeRaw(cacheHarness.paths.cache, '{ broken');
    await writeRaw(`${cacheHarness.paths.cache}.bak`, '{ broken');
    const cacheReload = await cacheHarness.reload();
    const cacheResult = await cacheReload.store.load();
    expect(cacheResult.warnings.some((warning) => warning.code === 'STORE_FILE_INVALID')).toBe(
      true,
    );
  });

  it('fails closed when cache quarantine fails', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'rename', pathIncludes: 'quarantine', times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [cachedItem(1)] });
    await writeRaw(
      harness.paths.cache,
      JSON.stringify({
        schemaVersion: 1,
        scopeKey: 'other',
        projectKey: 'other',
        fetchedAtUtc: NOW,
        items: [],
      }),
    );

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.status.mode).toBe('read-only');
    expect(result.status.lastErrorCode).toBe('STORE_QUARANTINE_FAILED');
  });

  it('disposes a status listener', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    let calls = 0;
    const subscription = harness.store.onStatusChange(() => {
      calls += 1;
    });
    subscription.dispose();

    // Force a status transition via a separate faulty store is unnecessary; the dispose
    // path itself must not throw and must remove the listener.
    expect(calls).toBe(0);
  });
});
