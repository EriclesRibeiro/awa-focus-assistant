import type { AppInfo } from '@shared/contracts/app';

export function createAppInfo(version: string, platform: string): AppInfo {
  return { version, platform };
}
