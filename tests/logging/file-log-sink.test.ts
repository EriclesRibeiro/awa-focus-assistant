import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterEach, describe, expect, it } from 'vitest';
import type { LogLevel } from '@shared/contracts/logging';
import { FileLogSink, type FileLogSinkOptions } from '@main/logging/file-log-sink';
import { NodeLogFileSystem } from '@main/logging/log-file-system';
import { createLogPaths, type LogPaths } from '@main/logging/log-paths';
import type { LogRecord } from '@main/logging/log-record';
import { FakeClock } from '../focus/helpers/fake-clock';
import { FaultyLogFileSystem } from './helpers/faulty-log-file-system';

const DAY_MS = 24 * 60 * 60 * 1000;
const dirs: string[] = [];

interface Harness {
  dir: string;
  paths: LogPaths;
  clock: FakeClock;
  sink: FileLogSink;
  stderr: string[];
}

async function setup(overrides: Partial<FileLogSinkOptions> = {}): Promise<Harness> {
  const dir = await mkdtemp(join(tmpdir(), 'awa-log-'));
  dirs.push(dir);
  const paths = createLogPaths(dir, 3);
  const clock = new FakeClock();
  const stderr: string[] = [];
  const sink = new FileLogSink({
    paths,
    fs: new NodeLogFileSystem(),
    clock,
    appVersion: '0.1.0',
    pid: 123,
    stderr: (message) => stderr.push(message),
    ...overrides,
  });
  return { dir, paths, clock, sink, stderr };
}

function record(index: number, level: LogLevel = 'info'): LogRecord {
  return {
    ts: '2026-11-20T12:00:00.000Z',
    level,
    event: `log.test${index}`,
    pid: 123,
    appVersion: '0.1.0',
    fields: { index },
  };
}

async function readRecords(path: string): Promise<LogRecord[]> {
  const content = await readFile(path, 'utf8').catch(() => '');
  return content
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as LogRecord);
}

async function readAll(dir: string): Promise<LogRecord[]> {
  const names = (await readdir(dir)).filter((name) => /^awa(\.\d+)?\.log$/.test(name));
  const records: LogRecord[] = [];
  for (const name of names) {
    records.push(...(await readRecords(join(dir, name))));
  }
  return records;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('FileLogSink', () => {
  it('creates the directory lazily and writes JSONL on flush', async () => {
    const harness = await setup();

    harness.sink.write(record(1));
    harness.sink.write(record(2));
    await harness.sink.flush();

    await expect(readRecords(harness.paths.current)).resolves.toEqual([record(1), record(2)]);
  });

  it('rotates and keeps three valid files in chronological order', async () => {
    const harness = await setup({ maxBytes: 260, batchIntervalMs: 5 });
    for (let index = 0; index < 8; index += 1) {
      harness.sink.write(record(index));
    }

    await harness.sink.flush();

    const names = (await readdir(harness.dir)).filter((name) => /^awa(\.\d+)?\.log$/.test(name));
    expect(names).toHaveLength(3);

    const records = await readAll(harness.dir);
    const testEvents = records
      .map((item) => item.event)
      .filter((event) => event.startsWith('log.test'));
    expect(testEvents.length).toBeGreaterThanOrEqual(3);
    expect(new Set(testEvents).size).toBe(testEvents.length);
    expect(records.some((item) => item.event === 'log.rotated' && item.level === 'info')).toBe(
      true,
    );
    expect(records.every((item) => typeof item.ts === 'string')).toBe(true);
  });

  it('prunes files older than the retention window and keeps unrelated files', async () => {
    const harness = await setup();
    await mkdir(harness.paths.dir, { recursive: true });
    const old = new Date(Date.parse(harness.clock.nowUtc()) - 10 * DAY_MS);

    const oldArchive = join(harness.paths.dir, 'awa.9.log');
    await writeFile(oldArchive, 'old\n', 'utf8');
    await utimes(oldArchive, old, old);

    const oldArchiveTwo = join(harness.paths.dir, 'awa.2.log');
    await writeFile(oldArchiveTwo, 'old\n', 'utf8');
    await utimes(oldArchiveTwo, old, old);

    const unrelated = join(harness.paths.dir, 'keep.txt');
    await writeFile(unrelated, 'keep', 'utf8');
    await utimes(unrelated, old, old);

    harness.sink.write(record(1));
    await harness.sink.flush();

    await expect(stat(oldArchive)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(oldArchiveTwo)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(unrelated)).resolves.toBeDefined();
    const records = await readRecords(harness.paths.current);
    expect(records.find((item) => item.event === 'log.retention.removed')?.fields).toMatchObject({
      count: 2,
    });
  });

  it('reports an append failure once and recovers on the next write', async () => {
    const faulty = new FaultyLogFileSystem(new NodeLogFileSystem(), [
      { operation: 'appendFile', times: 1, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });

    harness.sink.write(record(1));
    await harness.sink.flush();
    expect(harness.stderr).toEqual(['awa logger disabled: EACCES']);

    harness.sink.write(record(2));
    await harness.sink.flush();
    expect(await readRecords(harness.paths.current)).toEqual([record(2)]);
    expect(harness.stderr).toHaveLength(1);
  });

  it('continues in the current file when rotation fails', async () => {
    const faulty = new FaultyLogFileSystem(new NodeLogFileSystem(), [
      { operation: 'rename', times: 1, code: 'EPERM' },
    ]);
    const harness = await setup({ fs: faulty, maxBytes: 200 });

    harness.sink.write(record(1));
    await harness.sink.flush();
    harness.sink.write(record(2));
    await harness.sink.flush();

    expect(harness.stderr).toEqual(['awa logger rotate failed: EPERM']);
    expect(await readRecords(harness.paths.current)).toEqual([record(1), record(2)]);
  });

  it('drops the oldest low-severity records when the queue is full', async () => {
    const harness = await setup({ queueMax: 2, batchIntervalMs: 60_000 });

    harness.sink.write(record(1));
    harness.sink.write(record(2));
    harness.sink.write(record(3, 'error'));
    await harness.sink.flush();

    const records = await readRecords(harness.paths.current);
    const events = records.map((item) => item.event);
    expect(events).not.toContain('log.test1');
    expect(events).toContain('log.test2');
    expect(events).toContain('log.test3');
    expect(records.find((item) => item.event === 'log.dropped')?.fields).toMatchObject({
      count: 1,
      level: 'info',
    });
  });

  it('flushes on close and drops writes after close', async () => {
    const harness = await setup({ batchIntervalMs: 60_000 });

    harness.sink.write(record(1));
    await harness.sink.close();
    expect(await readRecords(harness.paths.current)).toEqual([record(1)]);

    harness.sink.write(record(2));
    await harness.sink.flush();
    expect(await readRecords(harness.paths.current)).toEqual([record(1)]);

    await expect(harness.sink.close()).resolves.toBeUndefined();
  });

  it('returns from close after the flush timeout', async () => {
    class BlockingFileSystem extends NodeLogFileSystem {
      override appendFile(path: string, data: string): Promise<void> {
        void path;
        void data;
        return new Promise<void>(() => {
          // intencionalmente nunca resolve
        });
      }
    }

    const harness = await setup({
      fs: new BlockingFileSystem(),
      flushTimeoutMs: 20,
      batchIntervalMs: 1,
    });
    harness.sink.write(record(1));

    const startedAt = performance.now();
    await harness.sink.close();

    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  it('reports an unavailable directory once and does not throw', async () => {
    const faulty = new FaultyLogFileSystem(new NodeLogFileSystem(), [
      { operation: 'mkdir', times: 10, code: 'EACCES' },
    ]);
    const harness = await setup({ fs: faulty });

    harness.sink.write(record(1));
    await harness.sink.flush();
    harness.sink.write(record(2));
    await harness.sink.flush();

    expect(harness.stderr).toEqual(['awa logger disabled: EACCES']);
  });

  it('writes 1000 records without interleaving lines', async () => {
    const harness = await setup();
    for (let index = 0; index < 1000; index += 1) {
      harness.sink.write(record(index));
    }

    await harness.sink.flush();

    const records = await readRecords(harness.paths.current);
    expect(records).toHaveLength(1000);
    expect(records.map((item) => item.fields.index)).toEqual(
      Array.from({ length: 1000 }, (_, index) => index),
    );
  });
});
