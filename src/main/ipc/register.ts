import { createAppInfo } from './app-info';

export interface IpcMainLike {
  handle(channel: string, listener: () => unknown): void;
}

export interface IpcDependencies {
  getVersion: () => string;
  getPlatform: () => string;
  openSettings: () => void;
}

export function registerIpcHandlers(
  ipcMain: IpcMainLike,
  { getVersion, getPlatform, openSettings }: IpcDependencies,
): string[] {
  const channels: string[] = [];

  const register = (channel: string, listener: () => unknown): void => {
    ipcMain.handle(channel, listener);
    channels.push(channel);
  };

  register('app:getInfo', () => createAppInfo(getVersion(), getPlatform()));
  register('app:openSettings', () => {
    openSettings();
  });

  return channels;
}
