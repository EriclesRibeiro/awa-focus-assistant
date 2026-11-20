import { describe, expect, it, vi } from 'vitest';
import { registerIpcHandlers } from '@main/ipc/register';

describe('IPC channel contract', () => {
  it('registers only the walking-skeleton channels', () => {
    const handlers = new Map<string, () => unknown>();
    const ipcMain = {
      handle: vi.fn((channel: string, listener: () => unknown) => {
        handlers.set(channel, listener);
      }),
    };
    const openSettings = vi.fn();

    const channels = registerIpcHandlers(ipcMain, {
      getVersion: () => '1.2.3',
      getPlatform: () => 'win32',
      openSettings,
    });

    expect(channels).toEqual(['app:getInfo', 'app:openSettings']);
    expect([...handlers.keys()]).toEqual(channels);
    expect(handlers.get('app:getInfo')?.()).toEqual({
      version: '1.2.3',
      platform: 'win32',
    });

    handlers.get('app:openSettings')?.();
    expect(openSettings).toHaveBeenCalledOnce();
  });
});
