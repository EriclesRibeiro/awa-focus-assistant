import { join } from 'node:path';

export interface LogPaths {
  dir: string;
  current: string;
  archived: readonly string[];
}

export function createLogPaths(dir: string, maxFiles = 3): LogPaths {
  const files = Math.max(2, Math.floor(maxFiles));
  return {
    dir,
    current: join(dir, 'awa.log'),
    archived: Array.from({ length: files - 1 }, (_, index) => join(dir, `awa.${index + 1}.log`)),
  };
}
