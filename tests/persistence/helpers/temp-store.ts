import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoreLimits } from '@main/persistence/local-store';
import { LocalStore, DEFAULT_STORE_LIMITS } from '@main/persistence/local-store';
import { NodeFileSystem, type FileSystemPort } from '@main/persistence/file-system';
import { createStorePaths, type StorePaths } from '@main/persistence/paths';
import { FakeClock } from '../../focus/helpers/fake-clock';
import { RecordingLogger } from '../../focus/helpers/recording-logger';

export interface TempStoreHarness {
  dir: string;
  paths: StorePaths;
  fs: FileSystemPort;
  clock: FakeClock;
  logger: RecordingLogger;
  store: LocalStore;
  limits: StoreLimits;
  reload(overrides?: { limits?: Partial<StoreLimits> }): Promise<{
    store: LocalStore;
    clock: FakeClock;
    logger: RecordingLogger;
    fs: FileSystemPort;
  }>;
  cleanup(): Promise<void>;
}

export interface TempStoreOptions {
  fs?: FileSystemPort;
  limits?: Partial<StoreLimits>;
  appVersion?: string;
}

export async function createTempStore(options: TempStoreOptions = {}): Promise<TempStoreHarness> {
  const dir = await mkdtemp(join(tmpdir(), 'awa-store-'));
  const paths = createStorePaths(dir);
  const limits = { ...DEFAULT_STORE_LIMITS, ...options.limits };
  const fs = options.fs ?? new NodeFileSystem();
  const clock = new FakeClock('2026-11-20T12:00:00.000Z');
  const logger = new RecordingLogger();
  const appVersion = options.appVersion ?? '0.1.0';

  const store = new LocalStore({
    fs,
    clock,
    logger,
    paths,
    appVersion,
    exclusive: true,
    limits,
  });

  return {
    dir,
    paths,
    fs,
    clock,
    logger,
    store,
    limits,
    reload(overrides: { limits?: Partial<StoreLimits> } = {}) {
      const nextClock = new FakeClock(clock.nowUtc());
      nextClock.setMono(clock.nowMonoMs());
      const nextLogger = new RecordingLogger();
      const nextStore = new LocalStore({
        fs,
        clock: nextClock,
        logger: nextLogger,
        paths,
        appVersion,
        exclusive: true,
        limits: { ...limits, ...overrides.limits },
      });
      return Promise.resolve({ store: nextStore, clock: nextClock, logger: nextLogger, fs });
    },
    async cleanup() {
      await store.close().catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function writeRaw(path: string, content: string): Promise<void> {
  await writeFile(path, content, 'utf8');
}
