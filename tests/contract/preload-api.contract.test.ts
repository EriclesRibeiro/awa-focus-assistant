import { describe, expect, it, vi } from 'vitest';
import { createAwaApi } from '../../src/preload/api';

describe('preload API contract', () => {
  it('maps getInfo to app:getInfo', async () => {
    const invoke = vi.fn().mockResolvedValue({ version: '1.2.3', platform: 'win32' });
    const api = createAwaApi({ invoke });

    await expect(api.app.getInfo()).resolves.toEqual({
      version: '1.2.3',
      platform: 'win32',
    });
    expect(invoke).toHaveBeenCalledWith('app:getInfo');
  });

  it('maps openSettings to app:openSettings', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const api = createAwaApi({ invoke });

    await api.app.openSettings();
    expect(invoke).toHaveBeenCalledWith('app:openSettings');
  });
});
