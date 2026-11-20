import { describe, expect, it, vi } from 'vitest';
import { createAwaApi } from '../../src/preload/api';

describe('preload surface', () => {
  it('exposes only app.getInfo and app.openSettings', () => {
    const api = createAwaApi({ invoke: vi.fn().mockResolvedValue(undefined) });

    expect(Object.keys(api)).toEqual(['app']);
    expect(Object.keys(api.app).sort()).toEqual(['getInfo', 'openSettings']);

    for (const forbidden of ['invoke', 'ipcRenderer', 'require', 'process', 'fs', 'fetch']) {
      expect(forbidden in api).toBe(false);
    }
  });
});
