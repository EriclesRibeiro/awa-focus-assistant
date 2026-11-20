import type { AppInfo } from './app';

export interface AwaApi {
  app: {
    getInfo(): Promise<AppInfo>;
    openSettings(): Promise<void>;
  };
}
