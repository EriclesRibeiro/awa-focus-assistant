import { vi, type Mock } from 'vitest';
import type { AppInfo } from '@shared/contracts/app';
import type { AwaApi } from '@shared/contracts/awa-api';
import type { IpcResult } from '@shared/contracts/ipc';

export interface FakeAwa {
  api: AwaApi;
  getInfo: Mock<() => Promise<IpcResult<AppInfo>>>;
  openSettings: Mock<() => Promise<IpcResult<{ opened: boolean }>>>;
}

const OK_INFO: IpcResult<AppInfo> = {
  ok: true,
  value: { version: '0.1.0', platform: 'win32' },
};

export function createFakeAwa(
  getInfo: Mock<() => Promise<IpcResult<AppInfo>>> = vi
    .fn<() => Promise<IpcResult<AppInfo>>>()
    .mockResolvedValue(OK_INFO),
  openSettings: Mock<() => Promise<IpcResult<{ opened: boolean }>>> = vi
    .fn<() => Promise<IpcResult<{ opened: boolean }>>>()
    .mockResolvedValue({ ok: true, value: { opened: true } }),
): FakeAwa {
  const noop = () => () => undefined;
  const api: AwaApi = {
    bar: {
      getState: vi.fn(),
      selectTask: vi.fn(),
      getTotals: vi.fn(),
      refresh: vi.fn(),
      getDetails: vi.fn(),
      setExpanded: vi.fn(),
      retryTransition: vi.fn(),
      openWorkItem: vi.fn(),
      openSettings,
      onSnapshot: noop,
      onTick: noop,
      onState: noop,
      onWarning: noop,
    },
    settings: {
      getState: vi.fn(),
      connect: vi.fn(),
      renewPat: vi.fn(),
      save: vi.fn(),
      changeProject: vi.fn(),
      changeOrganization: vi.fn(),
      openTokenPage: vi.fn(),
      onState: noop,
    },
    app: {
      getInfo,
    },
  };
  return { api, getInfo, openSettings };
}
