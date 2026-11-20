import { describe, expect, it, vi } from 'vitest';
import { createAwaApi, PRELOAD_CHANNELS, PRELOAD_EVENTS, type AwaIpcInvoker } from './api';

function createHarness(): {
  api: ReturnType<typeof createAwaApi>;
  invoke: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  listeners: Map<string, (payload: unknown) => void>;
} {
  const listeners = new Map<string, (payload: unknown) => void>();
  const invoke = vi.fn(() => Promise.resolve({ ok: true, value: {} }));
  const on = vi.fn((channel: string, listener: (payload: unknown) => void) => {
    listeners.set(channel, listener);
    return () => {
      listeners.delete(channel);
    };
  });
  const invoker: AwaIpcInvoker = { invoke, on };
  return { api: createAwaApi(invoker), invoke, on, listeners };
}

describe('createAwaApi', () => {
  it('exposes the frozen bar/settings/app surface', () => {
    const { api } = createHarness();

    expect(Object.keys(api)).toEqual(['bar', 'settings', 'app']);
    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.isFrozen(api.bar)).toBe(true);
    expect(Object.isFrozen(api.settings)).toBe(true);
    expect(Object.isFrozen(api.app)).toBe(true);
    expect('invoke' in api).toBe(false);
    expect('ipcRenderer' in api).toBe(false);
    expect('openSettings' in api.app).toBe(false);
  });

  it('maps methods to the named channels', async () => {
    const { api, invoke } = createHarness();

    await api.app.getInfo();
    expect(invoke).toHaveBeenCalledWith(PRELOAD_CHANNELS.appGetInfo, {});

    await api.bar.selectTask(1234, 'cmd-1');
    expect(invoke).toHaveBeenCalledWith(PRELOAD_CHANNELS.focusSelect, {
      workItemId: 1234,
      commandId: 'cmd-1',
    });

    await api.bar.openSettings();
    expect(invoke).toHaveBeenCalledWith(PRELOAD_CHANNELS.barOpenSettings, {});

    await api.settings.connect({
      organization: 'contoso',
      project: 'Portal',
      pat: 'transient-pat',
      commandId: 'cmd-2',
    });
    expect(invoke).toHaveBeenCalledWith(PRELOAD_CHANNELS.settingsConnect, {
      organization: 'contoso',
      project: 'Portal',
      pat: 'transient-pat',
      commandId: 'cmd-2',
    });
  });

  it('subscribes and unsubscribes named events', () => {
    const { api, on, listeners } = createHarness();
    const callback = vi.fn();

    const unsubscribe = api.bar.onState(callback);
    expect(on).toHaveBeenCalledWith(PRELOAD_EVENTS.barState, expect.any(Function));

    listeners.get(PRELOAD_EVENTS.barState)?.({ revision: 3 });
    expect(callback).toHaveBeenCalledWith({ revision: 3 });

    unsubscribe();
    expect(listeners.has(PRELOAD_EVENTS.barState)).toBe(false);
  });

  it('does not expose a generic invoke or a PAT getter', () => {
    const { api } = createHarness();

    expect('bar' in api && typeof api.bar).toBe('object');
    expect('getPat' in api.settings).toBe(false);
    expect('readPat' in api.settings).toBe(false);
    expect('removeAllListeners' in api.bar).toBe(false);
  });

  it('calls every documented invoke channel', async () => {
    const { api, invoke } = createHarness();

    const calls: Array<[() => Promise<unknown>, string, unknown]> = [
      [() => api.bar.getState(), 'bar:getState', {}],
      [() => api.bar.getTotals([1, 2]), 'focus:totals', { workItemIds: [1, 2] }],
      [() => api.bar.refresh('expand'), 'cache:refresh', { reason: 'expand' }],
      [() => api.bar.getDetails(1), 'details:get', { workItemId: 1 }],
      [() => api.bar.setExpanded(true), 'bar:setExpanded', { expanded: true }],
      [() => api.bar.retryTransition(), 'warning:retryTransition', {}],
      [() => api.bar.openWorkItem(1), 'workitem:open', { workItemId: 1 }],
      [() => api.settings.getState(), 'settings:getState', {}],
      [
        () => api.settings.renewPat({ pat: 'p', commandId: 'c' }),
        'settings:renewPat',
        { pat: 'p', commandId: 'c' },
      ],
      [() => api.settings.save({ commandId: 'c' }), 'settings:save', { commandId: 'c' }],
      [
        () => api.settings.changeProject({ project: 'P', commandId: 'c' }),
        'settings:changeProject',
        { project: 'P', commandId: 'c' },
      ],
      [
        () =>
          api.settings.changeOrganization({
            organization: 'O',
            project: 'P',
            pat: 'p',
            commandId: 'c',
          }),
        'settings:changeOrganization',
        { organization: 'O', project: 'P', pat: 'p', commandId: 'c' },
      ],
      [() => api.settings.openTokenPage(), 'settings:openTokenPage', {}],
    ];

    for (const [call, channel, payload] of calls) {
      await call();
      expect(invoke).toHaveBeenCalledWith(channel, payload);
    }
  });

  it('subscribes to every documented event channel', () => {
    const { api, on } = createHarness();
    const callback = vi.fn();

    api.bar.onSnapshot(callback);
    api.bar.onTick(callback);
    api.bar.onState(callback);
    api.bar.onWarning(callback);
    api.settings.onState(callback);

    expect(on.mock.calls.map((call) => String(call[0]))).toEqual([
      'focus:snapshot',
      'focus:tick',
      'bar:state',
      'focus:warning',
      'settings:state',
    ]);
  });
});
