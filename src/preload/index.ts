import { contextBridge, ipcRenderer } from 'electron';
import { createAwaApi } from './api';

const api = createAwaApi(ipcRenderer);

contextBridge.exposeInMainWorld('awa', api);
