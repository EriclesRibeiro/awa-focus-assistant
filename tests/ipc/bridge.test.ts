import { describe, expect, it, vi } from 'vitest';
import type { IpcResult } from '@shared/contracts/ipc';
import type { AdoWarning, ConnectionView, WorkItemSummary } from '@shared/domain/ado';
import type { FocusSnapshot, FocusWarning } from '@shared/domain/focus';
import type { CommitOutcome, PersistedConfig, PersistedScope } from '@shared/domain/store';
import type { WebContentsPort } from '@main/ipc/transport';
import { createIpcBridge, type IpcBridge } from '@main/ipc/create-ipc-bridge';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

const NOW = '2026-11-20T12:00:00.000Z';
const SCOPE: PersistedScope = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};
const CONNECTION: ConnectionView = {
  status: 'connected',
  lastRefreshAtUtc: NOW,
  nextRefreshAllowedAtUtc: null,
};
const ITEM: WorkItemSummary = {
  workItemId: 1234,
  title: 'Task',
  state: 'Active',
  category: 'InProgress',
  workItemType: 'Bug',
  url: 'https://dev.azure.com/Contoso/Portal/_workitems/edit/1234',
  changedAtUtc: NOW,
};
const SNAPSHOT: FocusSnapshot = {
  revision: 7,
  focus: null,
  updatedAtUtc: NOW,
};
const SAVED: CommitOutcome = {
  persisted: true,
  stateWritten: true,
  mode: 'read-write',
};

class FakeSender implements WebContentsPort {
  readonly sent: Array<{ channel: string; payload: unknown }> = [];
  destroyed = false;
  readonly mainFrame: { url: string; routingId: number };

  constructor(
    readonly id: number,
    role: 'bar' | 'settings',
  ) {
    this.mainFrame = {
      url: `http://localhost:5173/${role}.html`,
      routingId: id,
    };
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload });
  }
}

interface BridgeHarness {
  bridge: IpcBridge;
  bar: FakeSender;
  settings: FakeSender;
  invoke: (
    channel: string,
    payload: unknown,
    sender?: FakeSender,
    frame?: { url: string; routingId?: number },
  ) => Promise<IpcResult<unknown>>;
  gateway: ReturnType<typeof createFakeGateway>;
  store: ReturnType<typeof createFakeStore>;
  focus: ReturnType<typeof createFakeFocus>;
  secret: { deletePat: ReturnType<typeof vi.fn> };
  openSettings: ReturnType<typeof vi.fn>;
  openExternal: ReturnType<typeof vi.fn>;
  onMode: ReturnType<typeof vi.fn>;
  onShortcutChange: ReturnType<typeof vi.fn>;
  onAnchorChange: ReturnType<typeof vi.fn>;
  onSetPaused: ReturnType<typeof vi.fn>;
  logger: RecordingLogger;
  clock: FakeClock;
  stateListener: () => void;
}

function createFakeGateway() {
  const gateway = {
    connect: vi.fn(),
    renewPat: vi.fn(),
    deactivate: vi.fn().mockResolvedValue(undefined),
    activate: vi.fn().mockResolvedValue(undefined),
    refreshCache: vi.fn(),
    getDetails: vi.fn(),
    getCache: vi.fn(() => ({
      fetchedAtUtc: NOW,
      stale: false,
      items: [ITEM],
    })),
    getConnection: vi.fn(() => CONNECTION),
    hasPat: vi.fn(() => true),
    onUserInteraction: vi.fn().mockResolvedValue(undefined),
    setStateListener: vi.fn(),
  };
  gateway.connect.mockResolvedValue({
    connected: true,
    connection: CONNECTION,
    refresh: {
      source: 'network',
      items: [ITEM],
      fetchedAtUtc: NOW,
      stale: false,
      warnings: [],
    },
  });
  gateway.renewPat.mockResolvedValue({
    connected: true,
    connection: CONNECTION,
    refresh: {
      source: 'network',
      items: [ITEM],
      fetchedAtUtc: NOW,
      stale: false,
      warnings: [],
    },
  });
  gateway.refreshCache.mockResolvedValue({
    source: 'network',
    items: [ITEM],
    fetchedAtUtc: NOW,
    stale: false,
    warnings: [],
  });
  gateway.getDetails.mockResolvedValue({
    details: null,
    source: 'network',
    stale: false,
  });
  return gateway;
}

function createFakeStore() {
  let config: PersistedConfig = {
    automationEnabled: true,
    globalShortcut: null,
    barAnchor: 'top',
  };
  const store = {
    getScope: vi.fn<() => PersistedScope | null>(() => SCOPE),
    getConfig: vi.fn(() => config),
    getPendingTransition: vi.fn(() => null),
    status: vi.fn(() => ({
      mode: 'read-write' as const,
      schemaVersion: 1,
      lastErrorCode: null,
      retryAtUtc: null,
    })),
    saveConfig: vi.fn((next: PersistedConfig) => {
      config = next;
      return Promise.resolve(SAVED);
    }),
    changeProject: vi.fn().mockResolvedValue(SAVED),
  };
  return store;
}

function createFakeFocus() {
  return {
    select: vi.fn().mockResolvedValue({
      changed: true,
      snapshot: SNAPSHOT,
      persistence: 'persisted' as const,
    }),
    totalsFor: vi.fn((ids: readonly number[]) =>
      ids.map((workItemId) => ({ workItemId, totalMs: workItemId * 1000 })),
    ),
    snapshot: vi.fn(() => SNAPSHOT),
    clearForScopeChange: vi.fn().mockResolvedValue({
      cleared: true,
      persisted: true,
    }),
  };
}

function createHarness(
  options: { onMode?: boolean; onShortcutChange?: boolean } = {},
): BridgeHarness {
  const handlers = new Map<
    string,
    (event: Electron.IpcMainInvokeEvent, payload: unknown) => Promise<unknown>
  >();
  const ipcMain = {
    handle: (
      channel: string,
      listener: (event: Electron.IpcMainInvokeEvent, payload: unknown) => Promise<unknown>,
    ) => {
      handlers.set(channel, listener);
    },
  };
  const gateway = createFakeGateway();
  const store = createFakeStore();
  const focus = createFakeFocus();
  const secret = { deletePat: vi.fn().mockResolvedValue(true) };
  const openSettings = vi.fn();
  const openExternal = vi.fn().mockResolvedValue(undefined);
  const onMode = vi.fn();
  const onShortcutChange = vi.fn().mockResolvedValue(undefined);
  const onAnchorChange = vi.fn();
  const onSetPaused = vi.fn().mockResolvedValue(undefined);
  const logger = new RecordingLogger();
  const clock = new FakeClock();

  const bridge = createIpcBridge({
    ipcMain,
    focus,
    gateway,
    store,
    secret,
    logger,
    clock,
    env: {},
    devRendererUrl: 'http://localhost:5173',
    openSettings,
    openExternal,
    getVersion: () => '0.1.0',
    getPlatform: () => 'win32',
    ...(options.onMode === false ? {} : { onMode }),
    ...(options.onShortcutChange === false ? {} : { onShortcutChange }),
    onAnchorChange,
    onSetPaused,
  });

  const bar = new FakeSender(1, 'bar');
  const settings = new FakeSender(2, 'settings');
  bridge.registerWindow(bar, 'bar', 'display-1');
  bridge.registerWindow(settings, 'settings', null);

  const invoke: BridgeHarness['invoke'] = (channel, payload, sender = bar, frame) => {
    const handler = handlers.get(channel);
    if (!handler) {
      throw new Error(`Handler not registered: ${channel}`);
    }
    const event = {
      sender,
      senderFrame: frame ?? sender.mainFrame,
    } as unknown as Electron.IpcMainInvokeEvent;
    return handler(event, payload) as Promise<IpcResult<unknown>>;
  };

  const stateListener = gateway.setStateListener.mock.calls[0]?.[0] as (() => void) | undefined;

  return {
    bridge,
    bar,
    settings,
    invoke,
    gateway,
    store,
    focus,
    secret,
    openSettings,
    openExternal,
    onMode,
    onShortcutChange,
    onAnchorChange,
    onSetPaused,
    logger,
    clock,
    stateListener: stateListener ?? (() => undefined),
  };
}

describe('IPC bridge', () => {
  it('serves bar and settings bootstraps without exposing the PAT', async () => {
    const harness = createHarness();

    const bar = await harness.invoke('bar:getState', {});
    expect(bar).toMatchObject({
      ok: true,
      value: {
        state: {
          scope: { organization: 'Contoso', project: 'Portal' },
          connection: { status: 'connected' },
          cache: { items: [{ workItemId: 1234 }] },
        },
        focus: { revision: 7 },
      },
    });

    const settings = await harness.invoke('settings:getState', {}, harness.settings);
    expect(settings).toMatchObject({
      ok: true,
      value: {
        connection: { status: 'connected', hasPat: true },
      },
    });
    expect(JSON.stringify(settings)).not.toContain('pat');
  });

  it('rejects the wrong role and unregistered senders', async () => {
    const harness = createHarness();

    await expect(harness.invoke('settings:getState', {}, harness.bar)).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_UNAUTHORIZED' },
    });
    await expect(harness.invoke('bar:getState', {}, harness.settings)).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_UNAUTHORIZED' },
    });

    const unknown = new FakeSender(99, 'bar');
    await expect(harness.invoke('bar:getState', {}, unknown)).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_UNAUTHORIZED' },
    });
  });

  it('rejects iframe and untrusted frame URLs', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke('bar:getState', {}, harness.bar, {
        url: 'http://localhost:5173/bar.html',
        routingId: 999,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_UNAUTHORIZED' },
    });

    await expect(
      harness.invoke('bar:getState', {}, harness.bar, {
        url: 'http://evil.example/bar.html',
        routingId: 1,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_UNAUTHORIZED' },
    });
  });

  it('validates payloads strictly and enforces the size limit', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke('focus:select', {
        workItemId: 1234,
        commandId: 'cmd-1',
        extra: true,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_INVALID_ARGUMENT', details: ['extra'] },
    });

    await expect(
      harness.invoke('focus:select', {
        workItemId: 1234,
        commandId: 'cmd-1',
        padding: 'x'.repeat(70_000),
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_PAYLOAD_TOO_LARGE' },
    });
  });

  it('rate limits mutating commands and returns a retry hint', async () => {
    const harness = createHarness();

    for (let index = 0; index < 10; index += 1) {
      await expect(
        harness.invoke('focus:select', {
          workItemId: index + 1,
          commandId: `cmd-${index}`,
        }),
      ).resolves.toMatchObject({ ok: true });
    }

    const limited = await harness.invoke('focus:select', {
      workItemId: 99,
      commandId: 'cmd-over',
    });
    expect(limited).toMatchObject({
      ok: false,
      error: { code: 'IPC_RATE_LIMITED' },
    });
    if (!limited.ok) {
      expect(limited.error.retryAfterMs).toBeGreaterThan(0);
    }
  });

  it('returns IPC_BUSY for concurrent long operations', async () => {
    const harness = createHarness();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    harness.gateway.connect.mockImplementationOnce(async () => {
      await gate;
      return {
        connected: true,
        connection: CONNECTION,
        refresh: {
          source: 'network' as const,
          items: [ITEM],
          fetchedAtUtc: NOW,
          stale: false,
          warnings: [],
        },
      };
    });

    const first = harness.invoke(
      'settings:connect',
      {
        organization: 'Contoso',
        project: 'Portal',
        pat: 'awa-test-pat-ipc',
        commandId: 'cmd-1',
      },
      harness.settings,
    );
    const second = harness.invoke(
      'settings:connect',
      {
        organization: 'Contoso',
        project: 'Portal',
        pat: 'awa-test-pat-ipc',
        commandId: 'cmd-2',
      },
      harness.settings,
    );

    await expect(second).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_BUSY' },
    });
    release();
    await expect(first).resolves.toMatchObject({ ok: true });
    expect(JSON.stringify(harness.logger.records)).not.toContain('awa-test-pat-ipc');
  });

  it('opens work items with a URL built in the main process', async () => {
    const harness = createHarness();

    await expect(harness.invoke('workitem:open', { workItemId: 1234 })).resolves.toMatchObject({
      ok: true,
      value: { opened: true },
    });

    expect(harness.openExternal).toHaveBeenCalledWith(
      'https://dev.azure.com/Contoso/Portal/_workitems/edit/1234',
    );
  });

  it('opens Settings from the bar channel', async () => {
    const harness = createHarness();

    await expect(harness.invoke('bar:openSettings', {})).resolves.toMatchObject({
      ok: true,
      value: { opened: true },
    });
    expect(harness.openSettings).toHaveBeenCalledOnce();
  });

  it('saves settings and orchestrates a project change', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke(
        'settings:save',
        { automationEnabled: false, commandId: 'cmd-save' },
        harness.settings,
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.store.saveConfig).toHaveBeenCalledWith({
      automationEnabled: false,
      globalShortcut: null,
      barAnchor: 'top',
    });

    await expect(
      harness.invoke(
        'settings:changeProject',
        { project: 'Other', commandId: 'cmd-project' },
        harness.settings,
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.focus.clearForScopeChange).toHaveBeenCalledOnce();
    expect(harness.gateway.deactivate).toHaveBeenCalledOnce();
    expect(harness.gateway.activate).toHaveBeenCalledOnce();
    expect(harness.store.changeProject).toHaveBeenCalledWith({
      ...SCOPE,
      project: 'Other',
      projectKey: 'other',
    });
  });

  it('pauses and resumes the session from the bar channel', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke('focus:setPaused', { paused: true }, harness.bar),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.onSetPaused).toHaveBeenCalledWith(true);

    await expect(
      harness.invoke('focus:setPaused', { paused: false }, harness.bar),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.onSetPaused).toHaveBeenLastCalledWith(false);
  });

  it('applies the bar anchor before saving', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke(
        'settings:save',
        { barAnchor: 'left', commandId: 'cmd-anchor' },
        harness.settings,
      ),
    ).resolves.toMatchObject({ ok: true });

    expect(harness.onAnchorChange).toHaveBeenCalledWith('left');
    expect(harness.store.saveConfig).toHaveBeenCalledWith({
      automationEnabled: true,
      globalShortcut: null,
      barAnchor: 'left',
    });
  });

  it('orchestrates an organization change and removes the old PAT', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke(
        'settings:changeOrganization',
        {
          organization: 'Other',
          project: 'Project',
          pat: 'new-pat',
          commandId: 'cmd-org',
        },
        harness.settings,
      ),
    ).resolves.toMatchObject({ ok: true });

    expect(harness.focus.clearForScopeChange).toHaveBeenCalledOnce();
    expect(harness.gateway.deactivate).toHaveBeenCalledOnce();
    expect(harness.secret.deletePat).toHaveBeenCalledWith({
      organization: 'Contoso',
      scopeKey: 'contoso',
    });
    expect(harness.gateway.connect).toHaveBeenCalledWith({
      organization: 'Other',
      project: 'Project',
      pat: 'new-pat',
      commandId: 'cmd-org',
    });
  });

  it('publishes focus events only to bars and state to the right roles', () => {
    const harness = createHarness();

    harness.bridge.publishSnapshot(SNAPSHOT);
    expect(harness.bar.sent).toContainEqual({
      channel: 'focus:snapshot',
      payload: SNAPSHOT,
    });
    expect(harness.settings.sent).toHaveLength(0);

    const warning: AdoWarning = {
      code: 'ADO_OFFLINE',
      severity: 'warn',
      message: 'offline',
      action: 'retry',
    };
    harness.bridge.pushWarnings([warning]);
    harness.bridge.flush();

    const barState = harness.bar.sent.find((entry) => entry.channel === 'bar:state');
    expect(barState).toBeDefined();
    const settingsState = harness.settings.sent.find((entry) => entry.channel === 'settings:state');
    expect(settingsState).toBeDefined();
    expect(JSON.stringify(settingsState)).not.toContain('Task');
    expect(JSON.stringify(settingsState)).not.toContain('pat');
  });

  it('does not send events to destroyed windows', () => {
    const harness = createHarness();
    harness.bar.destroyed = true;

    harness.bridge.publishSnapshot(SNAPSHOT);
    expect(harness.bar.sent).toHaveLength(0);

    harness.bridge.publishTick({
      sessionId: 's',
      workItemId: 1,
      elapsedMs: 1,
      totalMs: 1,
      atUtc: NOW,
    });
    expect(harness.bar.sent).toHaveLength(0);
  });

  it('publishes state when the gateway state listener fires', () => {
    const harness = createHarness();

    harness.stateListener();
    harness.bridge.flush();

    expect(harness.bar.sent.some((entry) => entry.channel === 'bar:state')).toBe(true);
  });

  it('lists the registered channels and stops publishing after shutdown', () => {
    const harness = createHarness();

    expect(harness.bridge.channels()).toContain('bar:getState');
    expect(harness.bridge.channels()).toContain('settings:connect');
    expect(harness.bridge.channels()).toHaveLength(18);

    harness.bridge.shutdown();
    harness.bridge.publishState();
    harness.bridge.flush();
    expect(harness.bar.sent).toHaveLength(0);
  });

  it('serves totals, refresh, details and bar interactions', async () => {
    const harness = createHarness();

    await expect(harness.invoke('focus:totals', { workItemIds: [1, 1, 2] })).resolves.toMatchObject(
      {
        ok: true,
        value: {
          revision: 7,
          totals: [
            { workItemId: 1, totalMs: 1000 },
            { workItemId: 2, totalMs: 2000 },
          ],
        },
      },
    );

    await expect(harness.invoke('cache:refresh', { reason: 'manual' })).resolves.toMatchObject({
      ok: true,
    });
    expect(harness.gateway.refreshCache).toHaveBeenCalledWith('manual');

    harness.gateway.getDetails.mockResolvedValueOnce({
      details: null,
      source: 'network',
      stale: false,
      warning: {
        code: 'ADO_NOT_FOUND',
        severity: 'warn',
        message: 'not found',
        action: 'none',
      },
    });
    await expect(harness.invoke('details:get', { workItemId: 1234 })).resolves.toMatchObject({
      ok: true,
    });

    await expect(harness.invoke('bar:setMode', { mode: 'panel' })).resolves.toEqual({
      ok: true,
      value: { mode: 'panel' },
    });
    expect(harness.onMode).toHaveBeenCalledWith('display-1', 'panel');
    expect(harness.gateway.onUserInteraction).toHaveBeenCalledWith('expand');

    await expect(harness.invoke('warning:retryTransition', {})).resolves.toEqual({
      ok: true,
      value: { attempted: true },
    });
    expect(harness.gateway.onUserInteraction).toHaveBeenCalledWith('retry');
  });

  it('renews the PAT, opens the token page and serves app info', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke(
        'settings:renewPat',
        { pat: 'new-pat', commandId: 'cmd-renew' },
        harness.settings,
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.gateway.renewPat).toHaveBeenCalledWith({
      organization: 'Contoso',
      project: 'Portal',
      pat: 'new-pat',
      commandId: 'cmd-renew',
    });

    await expect(
      harness.invoke('settings:openTokenPage', {}, harness.settings),
    ).resolves.toMatchObject({ ok: true, value: { opened: true } });
    expect(harness.openExternal).toHaveBeenCalledWith(
      'https://dev.azure.com/Contoso/_usersSettings/tokens',
    );

    await expect(harness.invoke('app:getInfo', {})).resolves.toMatchObject({
      ok: true,
      value: { version: '0.1.0', platform: 'win32' },
    });
  });

  it('maps focus, store and missing-scope failures', async () => {
    const harness = createHarness();

    harness.focus.clearForScopeChange.mockResolvedValueOnce({
      cleared: false,
      persisted: false,
      warning: {
        code: 'STORE_WRITE_FAILED',
        severity: 'error',
        atUtc: NOW,
      },
    });
    await expect(
      harness.invoke(
        'settings:changeProject',
        { project: 'Other', commandId: 'cmd-1' },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'STORE_WRITE_FAILED' },
    });
    expect(harness.gateway.deactivate).not.toHaveBeenCalled();

    harness.store.changeProject.mockResolvedValueOnce({
      persisted: false,
      stateWritten: false,
      mode: 'read-only',
      warning: {
        code: 'STORE_READ_ONLY',
        severity: 'warn',
        atUtc: NOW,
      },
    });
    await expect(
      harness.invoke(
        'settings:changeProject',
        { project: 'Other', commandId: 'cmd-2' },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'STORE_READ_ONLY' },
    });

    harness.store.saveConfig.mockResolvedValueOnce({
      persisted: false,
      stateWritten: false,
      mode: 'read-only',
      warning: {
        code: 'STORE_READ_ONLY',
        severity: 'warn',
        atUtc: NOW,
      },
    });
    await expect(
      harness.invoke(
        'settings:save',
        { automationEnabled: false, commandId: 'cmd-3' },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'STORE_READ_ONLY' },
    });

    harness.store.getScope.mockReturnValue(null);
    await expect(harness.invoke('workitem:open', { workItemId: 1 })).resolves.toMatchObject({
      ok: false,
      error: { code: 'ADO_NOT_CONNECTED' },
    });
    await expect(
      harness.invoke('settings:openTokenPage', {}, harness.settings),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'ADO_NOT_CONNECTED' },
    });
    await expect(
      harness.invoke('settings:renewPat', { pat: 'new-pat', commandId: 'cmd-4' }, harness.settings),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'ADO_NOT_CONNECTED' },
    });
    await expect(
      harness.invoke(
        'settings:changeProject',
        { project: 'Other', commandId: 'cmd-5' },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'ADO_NOT_CONNECTED' },
    });
    await expect(
      harness.invoke(
        'settings:changeOrganization',
        {
          organization: 'Other',
          project: 'Project',
          pat: 'new-pat',
          commandId: 'cmd-6',
        },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'ADO_NOT_CONNECTED' },
    });
  });

  it('maps a secret deletion failure during organization change', async () => {
    const harness = createHarness();
    harness.secret.deletePat.mockRejectedValueOnce(
      Object.assign(new Error('delete failed'), {
        code: 'SECRET_DELETE_FAILED',
      }),
    );

    await expect(
      harness.invoke(
        'settings:changeOrganization',
        {
          organization: 'Other',
          project: 'Project',
          pat: 'new-pat',
          commandId: 'cmd-org',
        },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'SECRET_DELETE_FAILED' },
    });
  });

  it('adds connect warnings to the published bar state', async () => {
    const harness = createHarness();
    const connectWarning: AdoWarning = {
      code: 'ADO_OFFLINE',
      severity: 'warn',
      message: 'offline',
      action: 'retry',
    };
    harness.gateway.connect.mockResolvedValueOnce({
      connected: true,
      connection: { ...CONNECTION, status: 'offline' },
      refresh: {
        source: 'cache',
        items: [],
        fetchedAtUtc: null,
        stale: false,
        warnings: [connectWarning],
      },
      warning: connectWarning,
    });

    harness.gateway.getConnection.mockReturnValue({
      ...CONNECTION,
      status: 'offline',
    });
    await harness.invoke(
      'settings:connect',
      {
        organization: 'Contoso',
        project: 'Portal',
        pat: 'awa-test-pat-warning',
        commandId: 'cmd-warning',
      },
      harness.settings,
    );
    harness.bridge.flush();

    const barState = harness.bar.sent.find((entry) => entry.channel === 'bar:state')?.payload as
      { warnings: Array<{ code: string }> } | undefined;
    expect(barState?.warnings.some((warning) => warning.code === 'ADO_OFFLINE')).toBe(true);
    expect(JSON.stringify(harness.logger.records)).not.toContain('awa-test-pat-warning');
  });

  it('publishes focus warnings and handles unregistered windows', () => {
    const harness = createHarness();
    const warning: FocusWarning = {
      code: 'FOCUS_CHECKPOINT_FAILED',
      severity: 'warn',
      message: 'checkpoint failed',
      atUtc: NOW,
    };

    harness.bridge.publishWarning(warning);
    expect(harness.bar.sent).toContainEqual({
      channel: 'focus:warning',
      payload: warning,
    });

    harness.bridge.unregisterWindow(99);
    harness.bridge.unregisterWindow(harness.bar.id);
    harness.bridge.publishSnapshot(SNAPSHOT);
    expect(harness.bar.sent.filter((entry) => entry.channel === 'focus:snapshot')).toHaveLength(0);

    harness.bridge.shutdown();
  });

  it('accepts setMode without an onMode port', async () => {
    const harness = createHarness({ onMode: false });

    await expect(harness.invoke('bar:setMode', { mode: 'panel' })).resolves.toEqual({
      ok: true,
      value: { mode: 'panel' },
    });
  });

  it('changes the shortcut before saving and rolls back on store failure', async () => {
    const harness = createHarness();

    await expect(
      harness.invoke(
        'settings:save',
        { globalShortcut: 'Ctrl+Shift+F2', commandId: 'cmd-shortcut' },
        harness.settings,
      ),
    ).resolves.toMatchObject({ ok: true });

    expect(harness.onShortcutChange).toHaveBeenCalledWith('Ctrl+Shift+F2');
    expect(harness.store.saveConfig).toHaveBeenCalledWith({
      automationEnabled: true,
      globalShortcut: 'Ctrl+Shift+F2',
      barAnchor: 'top',
    });

    harness.store.saveConfig.mockResolvedValueOnce({
      persisted: false,
      stateWritten: false,
      mode: 'read-write',
      warning: {
        code: 'STORE_WRITE_FAILED',
        severity: 'error',
        atUtc: NOW,
      },
    });

    await expect(
      harness.invoke(
        'settings:save',
        { globalShortcut: null, commandId: 'cmd-rollback' },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'STORE_WRITE_FAILED' },
    });

    expect(harness.onShortcutChange).toHaveBeenLastCalledWith('Ctrl+Shift+F2');
  });

  it('maps a shortcut conflict and skips persistence', async () => {
    const harness = createHarness();
    harness.onShortcutChange.mockRejectedValueOnce(
      Object.assign(new Error('conflict'), {
        code: 'WINDOW_SHORTCUT_CONFLICT',
      }),
    );

    await expect(
      harness.invoke(
        'settings:save',
        { globalShortcut: 'Ctrl+Alt+X', commandId: 'cmd-conflict' },
        harness.settings,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'WINDOW_SHORTCUT_CONFLICT' },
    });
    expect(harness.store.saveConfig).not.toHaveBeenCalled();
  });
});
