import { contextBridge, ipcRenderer } from 'electron';
import { createAwaApi, type AwaIpcInvoker } from './api';

const invoker: AwaIpcInvoker = {
  invoke: (channel, payload) => ipcRenderer.invoke(channel, payload),
  on: (channel, listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown) => {
      listener(payload);
    };
    ipcRenderer.on(channel, wrapped);
    return () => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('awa', createAwaApi(invoker));
