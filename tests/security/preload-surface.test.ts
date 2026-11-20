import { describe, expect, it, vi } from 'vitest';
import { createAwaApi, type AwaIpcInvoker } from '../../src/preload/api';

function createApi() {
  const invoker: AwaIpcInvoker = {
    invoke: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    on: vi.fn(() => () => undefined),
  };
  return { api: createAwaApi(invoker), invoker };
}

describe('preload surface', () => {
  it('exposes only the named bar/settings/app groups', () => {
    const { api } = createApi();

    expect(Object.keys(api)).toEqual(['bar', 'settings', 'app']);
    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.isFrozen(api.bar)).toBe(true);
    expect(Object.isFrozen(api.settings)).toBe(true);
    expect(Object.isFrozen(api.app)).toBe(true);

    for (const forbidden of [
      'invoke',
      'send',
      'ipcRenderer',
      'require',
      'process',
      'fs',
      'fetch',
      'openExternal',
    ]) {
      expect(forbidden in api).toBe(false);
    }
  });

  it('does not expose a PAT getter or a generic listener remover', () => {
    const { api } = createApi();

    expect('getPat' in api.settings).toBe(false);
    expect('readPat' in api.settings).toBe(false);
    expect('getPat' in api.bar).toBe(false);
    expect('removeAllListeners' in api.bar).toBe(false);
    expect('removeAllListeners' in api.settings).toBe(false);
  });

  it('returns a remover for every event subscription', () => {
    const { api } = createApi();
    const callback = vi.fn();

    for (const unsubscribe of [
      api.bar.onSnapshot(callback),
      api.bar.onTick(callback),
      api.bar.onState(callback),
      api.bar.onWarning(callback),
      api.settings.onState(callback),
    ]) {
      expect(unsubscribe).toBeTypeOf('function');
    }
  });
});
