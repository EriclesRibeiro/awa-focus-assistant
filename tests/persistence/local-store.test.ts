import { afterEach, describe, expect, it } from 'vitest';
import { readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { CachedWorkItem, Notice, PersistedScope } from '@shared/domain/store';
import type { SessionRecord } from '@shared/domain/focus';
import { createTempStore, readJson, type TempStoreHarness, writeRaw } from './helpers/temp-store';
import { FaultyFileSystem } from './helpers/faulty-file-system';
import { NodeFileSystem } from '@main/persistence/file-system';
import {
  makeActiveSession,
  makeCheckpoint,
  makePersistedFocus,
  makeSession,
} from '../focus/helpers/fixtures';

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

function makeFocus(workItemId = 1234): {
  focus: ReturnType<typeof makePersistedFocus>;
  session: SessionRecord;
} {
  const active = makeActiveSession({ workItemId });
  const checkpoint = makeCheckpoint({
    sessionId: active.id,
    workItemId,
    elapsedMs: 5000,
  });
  return {
    focus: {
      workItemId,
      pinnedAtUtc: NOW,
      activeSession: active,
      checkpoint,
    },
    session: makeSession({
      id: active.id,
      workItemId,
      durationMs: 5000,
      endReason: 'switch',
    }),
  };
}

describe('LocalStore', () => {
  it('loads an empty store without writing', async () => {
    const harness = await setup();
    const result = await harness.store.load();

    expect(result.state.scope).toBeNull();
    expect(result.sessions).toEqual([]);
    expect(result.cache.items).toEqual([]);
    expect(result.status.mode).toBe('read-write');
    expect(result.warnings).toEqual([]);
  });

  it('initializes scope and roundtrips the three files', async () => {
    const harness = await setup();
    await harness.store.load();

    const outcome = await harness.store.initialize(SCOPE, CONFIG);

    expect(outcome).toMatchObject({ persisted: true, stateWritten: true });
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({
      scope: { scopeKey: 'contoso', projectKey: 'portal' },
      config: CONFIG,
      focus: null,
      pendingSessions: [],
    });
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({ scopeKey: 'contoso', sessions: [] });
    const cache = await readJson(harness.paths.cache);
    expect(cache).toMatchObject({ scopeKey: 'contoso', projectKey: 'portal', items: [] });
  });

  it('commits focus and appends a session', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = makeFocus();

    const outcome = await harness.store.commitFocus({
      focus,
      appendSessions: [session],
      reason: 'select',
      commandId: 'cmd-1',
    });

    expect(outcome).toMatchObject({ persisted: true, stateWritten: true });
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({
      focus: { workItemId: 1234, activeSession: { id: session.id } },
      pendingSessions: [],
    });
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({
      sessions: [expect.objectContaining({ id: session.id, durationMs: 5000 })],
    });

    const reloaded = await harness.reload();
    const loaded = await reloaded.store.load();
    expect(loaded.state.focus?.activeSession?.id).toBe(session.id);
    expect(loaded.sessions).toHaveLength(1);
  });

  it('round-trips accented cache content as UTF-8', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const title =
      'Autentica\u00e7\u00e3o do portal: valida\u00e7\u00e3o de token e mensagens de erro';
    await harness.store.saveCache({
      fetchedAtUtc: NOW,
      items: [{ ...makeCachedItem(1234), title }],
    });

    const reloaded = await harness.reload();
    const loaded = await reloaded.store.load();

    expect(loaded.cache.items[0]?.title).toBe(title);
    expect(loaded.cache.items[0]?.title).not.toContain('\uFFFD');
  });

  it('keeps the outbox durable when the sessions append fails, then flushes it', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'sessions.json', skip: 1, times: 1 },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = makeFocus();

    const outcome = await harness.store.commitFocus({
      focus,
      appendSessions: [session],
      reason: 'select',
    });

    expect(outcome).toMatchObject({ persisted: false, stateWritten: true });
    expect(outcome.warning?.code).toBe('STORE_SESSIONS_APPEND_FAILED');
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({ pendingSessions: [expect.objectContaining({ id: session.id })] });
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({ sessions: [] });

    const reloaded = await harness.reload();
    const loaded = await reloaded.store.load();
    expect(loaded.sessions).toHaveLength(1);
    expect(loaded.state.focus?.workItemId).toBe(1234);
    expect(loaded.warnings.some((warning) => warning.code === 'STORE_OUTBOX_PENDING')).toBe(true);

    const flush = await reloaded.store.flushOutbox();
    expect(flush).toMatchObject({ persisted: true, stateWritten: true });
    const flushedState = await readJson(harness.paths.state);
    expect(flushedState).toMatchObject({ pendingSessions: [] });
    const flushedSessions = await readJson(harness.paths.sessions);
    expect(flushedSessions).toMatchObject({
      sessions: [expect.objectContaining({ id: session.id })],
    });
  });

  it('recovers a corrupt main file from the backup', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.saveConfig({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });
    await writeRaw(harness.paths.state, '{ broken json');

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.state.scope?.scopeKey).toBe('contoso');
    expect(result.warnings.some((warning) => warning.code === 'STORE_BACKUP_RESTORED')).toBe(true);
    expect(result.status.mode).toBe('read-write');
  });

  it('quarantines both invalid main and backup and starts empty', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.saveConfig({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });
    await writeRaw(harness.paths.state, '{ broken');
    await writeRaw(`${harness.paths.state}.bak`, '{ also broken');

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.state.scope).toBeNull();
    expect(result.status.mode).toBe('read-write');
    expect(result.warnings.some((warning) => warning.code === 'STORE_FILE_INVALID')).toBe(true);
    const quarantined = await readdir(harness.paths.quarantineDir);
    expect(quarantined.length).toBeGreaterThanOrEqual(2);
  });

  it('enters read-only for a schema version newer than supported', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await writeRaw(harness.paths.state, JSON.stringify({ schemaVersion: 2 }));

    const reloaded = await harness.reload();
    const result = await reloaded.store.load();

    expect(result.status).toMatchObject({
      mode: 'read-only',
      lastErrorCode: 'STORE_SCHEMA_TOO_NEW',
    });
    const before = await readJson(harness.paths.state);
    const outcome = await reloaded.store.commitFocus({
      focus: null,
      appendSessions: [],
      reason: 'checkpoint',
    });
    expect(outcome).toMatchObject({ persisted: false, stateWritten: false, mode: 'read-only' });
    expect(await readJson(harness.paths.state)).toEqual(before);
  });

  it('preserves sessions on initialize in the same organization', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = makeFocus();
    await harness.store.commitFocus({ focus, appendSessions: [session], reason: 'select' });
    await harness.store.saveCache({
      fetchedAtUtc: NOW,
      items: [makeCachedItem(1234)],
    });

    const outcome = await harness.store.initialize(SCOPE, CONFIG);

    expect(outcome.persisted).toBe(true);
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({ focus: null, pendingTransition: null });
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({ sessions: [expect.objectContaining({ id: session.id })] });
    const cache = await readJson(harness.paths.cache);
    expect(cache).toMatchObject({ items: [] });
  });

  it('quarantines the old store when the organization changes', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = makeFocus();
    await harness.store.commitFocus({ focus, appendSessions: [session], reason: 'select' });
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [makeCachedItem(1234)] });

    const nextScope: PersistedScope = {
      organization: 'Other',
      project: 'Project',
      scopeKey: 'other',
      projectKey: 'project',
    };
    const outcome = await harness.store.initialize(nextScope, CONFIG);

    expect(outcome.persisted).toBe(true);
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({ scope: { scopeKey: 'other' }, focus: null });
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({ scopeKey: 'other', sessions: [] });
    const cache = await readJson(harness.paths.cache);
    expect(cache).toMatchObject({ scopeKey: 'other', projectKey: 'project', items: [] });
    const quarantined = await readdir(harness.paths.quarantineDir);
    expect(quarantined.length).toBeGreaterThanOrEqual(3);
  });

  it('preserves sessions and clears cache and focus on project change', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = makeFocus();
    await harness.store.commitFocus({ focus, appendSessions: [session], reason: 'select' });
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [makeCachedItem(1234)] });

    const outcome = await harness.store.changeProject({
      ...SCOPE,
      project: 'Other',
      projectKey: 'other',
    });

    expect(outcome).toMatchObject({ persisted: true, stateWritten: true });
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({
      scope: { organization: 'Contoso', project: 'Other', projectKey: 'other' },
      focus: null,
      pendingTransition: null,
    });
    const sessions = await readJson(harness.paths.sessions);
    expect(sessions).toMatchObject({ sessions: [expect.objectContaining({ id: session.id })] });
    const cache = await readJson(harness.paths.cache);
    expect(cache).toMatchObject({ projectKey: 'other', items: [] });
  });

  it('truncates cache and notices and warns', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const items = Array.from({ length: 5100 }, (_, index) => makeCachedItem(index + 1));
    const cacheOutcome = await harness.store.saveCache({ fetchedAtUtc: NOW, items });
    expect(cacheOutcome.persisted).toBe(true);
    const cache = (await readJson(harness.paths.cache)) as { items: unknown[] };
    expect(cache.items).toHaveLength(5000);

    const notices = Array.from({ length: 25 }, (_, index) => makeNotice(index));
    const noticeOutcome = await harness.store.saveNotices(notices);
    expect(noticeOutcome.persisted).toBe(true);
    const state = await readJson(harness.paths.state);
    expect((state as { notices: unknown[] }).notices).toHaveLength(20);
  });

  it('enters read-only on a write failure and recovers after backoff', async () => {
    const faulty = new FaultyFileSystem(new NodeFileSystem(), [
      { operation: 'write', pathIncludes: 'state.json', skip: 1, times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const failed = await harness.store.saveConfig({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });
    expect(failed).toMatchObject({ persisted: false, stateWritten: false, mode: 'read-only' });
    expect(harness.store.status()).toMatchObject({
      mode: 'read-only',
      lastErrorCode: 'STORE_WRITE_FAILED',
    });

    harness.clock.advance(31_000);
    const recovered = await harness.store.saveConfig({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });
    expect(recovered).toMatchObject({ persisted: true, stateWritten: true, mode: 'read-write' });
    const state = await readJson(harness.paths.state);
    expect(state).toMatchObject({ config: { automationEnabled: false } });
  });

  it('rejects writes after close', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.close();

    await expect(
      harness.store.commitFocus({ focus: null, appendSessions: [], reason: 'checkpoint' }),
    ).rejects.toMatchObject({ code: 'STORE_CLOSED' });
  });

  it('serializes concurrent focus commits', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);

    const sessions = Array.from({ length: 20 }, (_, index) =>
      makeSession({ id: randomUUID(), workItemId: index + 1, durationMs: index + 1 }),
    );

    await Promise.all(
      sessions.map((session) =>
        harness.store.commitFocus({
          focus: makeFocus(session.workItemId).focus,
          appendSessions: [session],
          reason: 'select',
        }),
      ),
    );

    const persisted = await readJson(harness.paths.sessions);
    expect((persisted as { sessions: unknown[] }).sessions).toHaveLength(20);
  });

  it('does not write secrets or work item content to logs', async () => {
    const harness = await setup();
    await harness.store.load();
    await harness.store.initialize(SCOPE, CONFIG);
    const { focus, session } = makeFocus();
    await harness.store.commitFocus({ focus, appendSessions: [session], reason: 'select' });
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [makeCachedItem(1234)] });

    const serialized = JSON.stringify(harness.logger.records).toLowerCase();
    for (const forbidden of ['pat', 'authorization', 'description', 'acceptance']) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(serialized).not.toContain('title');
  });

  it('exposes defensive snapshots of cache, pending, config and scope', async () => {
    const harness = await setup();
    await harness.store.load();

    expect(harness.store.getScope()).toBeNull();
    expect(harness.store.getCache()).toEqual({ fetchedAtUtc: null, items: [] });
    expect(harness.store.getPendingTransition()).toBeNull();
    expect(harness.store.getConfig()).toEqual(CONFIG);

    await harness.store.initialize(SCOPE, CONFIG);
    await harness.store.saveCache({ fetchedAtUtc: NOW, items: [makeCachedItem(1)] });
    await harness.store.savePendingTransition({
      workItemId: 1,
      fromState: 'New',
      toState: 'Active',
      lastErrorCode: 'ADO_SERVER',
      attempts: 1,
      createdAtUtc: NOW,
      updatedAtUtc: NOW,
    });
    await harness.store.saveConfig({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });

    expect(harness.store.getScope()).toMatchObject({ project: 'Portal' });
    expect(harness.store.getCache().items).toHaveLength(1);
    expect(harness.store.getPendingTransition()).toMatchObject({ attempts: 1 });
    expect(harness.store.getConfig()).toEqual({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });

    const cache = harness.store.getCache();
    const firstCached = cache.items[0];
    if (firstCached) {
      firstCached.title = 'Changed';
    }
    const pending = harness.store.getPendingTransition();
    if (pending) {
      pending.attempts = 99;
    }
    const config = harness.store.getConfig();
    config.automationEnabled = true;
    const scope = harness.store.getScope();
    if (scope) {
      scope.project = 'Changed';
    }

    expect(harness.store.getCache().items[0]?.title).toBe('Task 1');
    expect(harness.store.getPendingTransition()?.attempts).toBe(1);
    expect(harness.store.getConfig().automationEnabled).toBe(false);
    expect(harness.store.getScope()?.project).toBe('Portal');
  });
});

function makeCachedItem(workItemId: number): CachedWorkItem {
  return {
    workItemId,
    title: `Task ${workItemId}`,
    state: 'Active',
    category: 'InProgress',
    workItemType: 'Task',
    url: `https://dev.azure.com/contoso/Portal/_workitems/edit/${workItemId}`,
    changedAtUtc: NOW,
  };
}

function makeNotice(index: number): Notice {
  return {
    id: randomUUID(),
    code: `notice-${index}`,
    severity: 'info',
    createdAtUtc: NOW,
    dismissedAtUtc: null,
  };
}
