import { join } from 'node:path';

export interface StorePaths {
  dataDir: string;
  state: string;
  sessions: string;
  cache: string;
  quarantineDir: string;
}

export interface StorePathOverrides {
  state?: string;
  sessions?: string;
  cache?: string;
  quarantineDir?: string;
}

export function createStorePaths(dataDir: string, overrides: StorePathOverrides = {}): StorePaths {
  return {
    dataDir,
    state: join(dataDir, overrides.state ?? 'state.json'),
    sessions: join(dataDir, overrides.sessions ?? 'sessions.json'),
    cache: join(dataDir, overrides.cache ?? 'cache.json'),
    quarantineDir: join(dataDir, overrides.quarantineDir ?? 'quarantine'),
  };
}
