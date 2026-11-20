import { app, ipcMain } from 'electron';
import { createAppInfo } from './app-info';

export interface IpcDependencies {
  openSettings: () => void;
}

export function registerIpcHandlers({ openSettings }: IpcDependencies): void {
  ipcMain.handle('app:getInfo', () => createAppInfo(app.getVersion(), process.platform));
  ipcMain.handle('app:openSettings', () => {
    openSettings();
  });
}
