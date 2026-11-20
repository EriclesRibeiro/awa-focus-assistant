import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppLogger } from '@main/bootstrap/create-logger';
import type { LogRecord } from '@main/logging/log-record';
import { FakeClock } from '../focus/helpers/fake-clock';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'awa-bootstrap-log-'));
  dirs.push(dir);
  return dir;
}

async function readRecords(path: string): Promise<LogRecord[]> {
  const content = await readFile(path, 'utf8');
  return content
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as LogRecord);
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('createAppLogger', () => {
  it('uses the documented defaults under userData/logs', async () => {
    const dir = await tempDir();
    const logger = createAppLogger({
      userDataDir: dir,
      appVersion: '1.2.3',
      env: {},
      clock: new FakeClock(),
      pid: 42,
    });
    logger.info('log.test');
    await logger.close();

    const records = await readRecords(join(dir, 'logs', 'awa.log'));
    expect(records[0]).toMatchObject({
      event: 'log.started',
      appVersion: '1.2.3',
      pid: 42,
      fields: {
        level: 'info',
        file: 'awa.log',
        maxBytes: 5 * 1024 * 1024,
        maxFiles: 3,
      },
    });
    expect(records.some((record) => record.event === 'log.test')).toBe(true);
  });

  it('applies environment overrides', async () => {
    const dir = await tempDir();
    const logDir = join(dir, 'custom-logs');
    const logger = createAppLogger({
      userDataDir: dir,
      appVersion: '1.2.3',
      env: {
        AWA_LOG_DIR: logDir,
        AWA_LOG_LEVEL: 'debug',
        AWA_LOG_MAX_BYTES: '1024',
        AWA_LOG_MAX_FILES: '4',
        AWA_LOG_RETENTION_DAYS: '2',
      },
      clock: new FakeClock(),
      pid: 7,
    });
    logger.debug('log.test', { value: 1 });
    await logger.close();

    const records = await readRecords(join(logDir, 'awa.log'));
    expect(records[0]?.fields).toMatchObject({
      level: 'debug',
      maxBytes: 1024,
      maxFiles: 4,
    });
    expect(records[1]).toMatchObject({ level: 'debug', event: 'log.test' });
  });

  it('falls back on invalid environment values and resolves relative dirs', async () => {
    const dir = await tempDir();
    const logger = createAppLogger({
      userDataDir: dir,
      appVersion: '1.2.3',
      env: {
        AWA_LOG_DIR: 'relative-logs',
        AWA_LOG_LEVEL: 'verbose',
        AWA_LOG_MAX_BYTES: 'nope',
        AWA_LOG_MAX_FILES: '1',
        AWA_LOG_MAX_LINE_BYTES: '1',
      },
      clock: new FakeClock(),
      pid: 7,
    });
    await logger.close();

    const records = await readRecords(join(dir, 'relative-logs', 'awa.log'));
    expect(records[0]?.fields).toMatchObject({
      level: 'info',
      maxBytes: 5 * 1024 * 1024,
      maxFiles: 3,
    });
  });
});
