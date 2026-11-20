import type { AppInfo } from '@shared/contracts/app';
import type { AwaApi } from '@shared/contracts/awa-api';

export interface AwaIpcInvoker {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

export function createAwaApi(ipcRenderer: AwaIpcInvoker): AwaApi {
  return {
    app: {
      getInfo: () => ipcRenderer.invoke('app:getInfo') as Promise<AppInfo>,
      openSettings: () => ipcRenderer.invoke('app:openSettings') as Promise<void>,
    },
  };
}
