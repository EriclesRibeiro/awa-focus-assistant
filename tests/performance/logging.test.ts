import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { FileLogSink } from '@main/logging/file-log-sink';
import { NodeLogFileSystem } from '@main/logging/log-file-system';
import { createLogPaths } from '@main/logging/log-paths';
import { AwaLogger } from '@main/logging/logger';
import { MemoryLogSink } from '@main/logging/memory-log-sink';
import { Redactor } from '@main/logging/redactor';
import { FakeClock } from '../focus/helpers/fake-clock';

describe('Logger performance', () => {
  it('enqueues 10k records and flushes to memory within the budget', async () => {
    const clock = new FakeClock();
    const sink = new MemoryLogSink();
    const logger = AwaLogger.create({
      level: 'info',
      sink,
      redactor: new Redactor(),
      clock,
      appVersion: '0.1.0',
      pid: 1,
    });

    const enqueueStart = performance.now();
    for (let index = 0; index < 10_000; index += 1) {
      logger.info('log.perf', { index, commandId: 'cmd-1' });
    }
    const enqueueMs = performance.now() - enqueueStart;

    const flushStart = performance.now();
    await logger.flush();
    const flushMs = performance.now() - flushStart;

    expect(enqueueMs).toBeLessThan(100);
    expect(flushMs).toBeLessThan(1000);
    expect(sink.records).toHaveLength(10_000);
  });

  it('flushes 10k records to a real file within the budget', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'awa-log-perf-'));
    const clock = new FakeClock();
    const sink = new FileLogSink({
      paths: createLogPaths(dir),
      fs: new NodeLogFileSystem(),
      clock,
      appVersion: '0.1.0',
      pid: 1,
    });
    const logger = AwaLogger.create({
      level: 'info',
      sink,
      redactor: new Redactor(),
      clock,
      appVersion: '0.1.0',
      pid: 1,
    });

    try {
      const enqueueStart = performance.now();
      for (let index = 0; index < 10_000; index += 1) {
        logger.info('log.perf', { index, commandId: 'cmd-1' });
      }
      const enqueueMs = performance.now() - enqueueStart;

      const flushStart = performance.now();
      await logger.flush();
      const flushMs = performance.now() - flushStart;

      expect(enqueueMs).toBeLessThan(100);
      expect(flushMs).toBeLessThan(1000);
    } finally {
      await logger.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
