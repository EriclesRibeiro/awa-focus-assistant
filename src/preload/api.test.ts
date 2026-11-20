import { describe, expect, it, vi } from 'vitest';
import { createAwaApi } from './api';

describe('createAwaApi', () => {
  it('exposes only the fixed app surface', () => {
    const invoke = vi.fn().mockResolvedValue({ version: '1.2.3', platform: 'win32' });
    const api = createAwaApi({ invoke });

    expect(Object.keys(api)).toEqual(['app']);
    expect(Object.keys(api.app).sort()).toEqual(['getInfo', 'openSettings']);
    expect('invoke' in api).toBe(false);
    expect('ipcRenderer' in api).toBe(false);
    expect('require' in api).toBe(false);
    expect('process' in api).toBe(false);
  });

  it('calls app:getInfo and returns the info', async () => {
    const invoke = vi.fn().mockResolvedValue({ version: '1.2.3', platform: 'win32' });
    const api = createAwaApi({ invoke });

    await expect(api.app.getInfo()).resolves.toEqual({
      version: '1.2.3',
      platform: 'win32',
    });
    expect(invoke).toHaveBeenCalledWith('app:getInfo');
  });

  it('calls app:openSettings', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const api = createAwaApi({ invoke });

    await api.app.openSettings();
    expect(invoke).toHaveBeenCalledWith('app:openSettings');
  });
});
