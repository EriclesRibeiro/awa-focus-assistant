import { vi, type Mock } from 'vitest';
import type { AppInfo } from '@shared/contracts/app';
import type { AwaApi } from '@shared/contracts/awa-api';

export interface FakeAwa {
  api: AwaApi;
  getInfo: Mock<() => Promise<AppInfo>>;
  openSettings: Mock<() => Promise<void>>;
}

export function createFakeAwa(
  getInfo: Mock<() => Promise<AppInfo>> = vi.fn<() => Promise<AppInfo>>().mockResolvedValue({
    version: '0.1.0',
    platform: 'win32',
  }),
  openSettings: Mock<() => Promise<void>> = vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
): FakeAwa {
  const api: AwaApi = { app: { getInfo, openSettings } };
  return { api, getInfo, openSettings };
}
