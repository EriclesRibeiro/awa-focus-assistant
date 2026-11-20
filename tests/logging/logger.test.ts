import { describe, expect, it } from 'vitest';
import { serializeRecord, type LogRecord } from '@main/logging/log-record';
import type { LogLevel } from '@shared/contracts/logging';
import { AwaLogger } from '@main/logging/logger';
import { MemoryLogSink } from '@main/logging/memory-log-sink';
import { Redactor } from '@main/logging/redactor';
import { FakeClock } from '../focus/helpers/fake-clock';

interface SetupOptions {
  level?: LogLevel;
  maxLineBytes?: number;
  redactor?: Redactor;
  clock?: FakeClock;
}

function setup(options: SetupOptions = {}): {
  logger: AwaLogger;
  sink: MemoryLogSink;
  clock: FakeClock;
} {
  const clock = options.clock ?? new FakeClock();
  const sink = new MemoryLogSink();
  const logger = AwaLogger.create({
    level: options.level ?? 'debug',
    sink,
    redactor: options.redactor ?? new Redactor(),
    clock,
    appVersion: '1.0.0',
    pid: 99,
    maxLineBytes: options.maxLineBytes,
  });
  return { logger, sink, clock };
}

function only(sink: MemoryLogSink): LogRecord {
  const [record] = sink.records;
  expect(record).toBeDefined();
  return record as LogRecord;
}

describe('AwaLogger', () => {
  it('writes a structured record with the injected clock and process data', () => {
    const { logger, sink } = setup();

    logger.info('log.test', { count: 2, ok: true });

    expect(only(sink)).toMatchObject({
      ts: '2026-11-20T12:00:00.000Z',
      level: 'info',
      event: 'log.test',
      pid: 99,
      appVersion: '1.0.0',
      fields: { count: 2, ok: true },
    });
  });

  it('merges child context with child-overrides-parent semantics', () => {
    const { logger, sink } = setup();
    const child = logger.child({ component: 'store', commandId: 'a' });
    const grandchild = child.child({ commandId: 'b' });

    grandchild.info('store.write', { component: 'override', count: 1 });

    expect(only(sink).fields).toEqual({
      component: 'override',
      commandId: 'b',
      count: 1,
    });
  });

  it('honors the minimum level', () => {
    const { logger, sink } = setup({ level: 'warn' });

    logger.debug('log.debug');
    logger.info('log.info');
    logger.warn('log.warn');
    logger.error('log.error');

    expect(sink.records.map((record) => record.event)).toEqual(['log.warn', 'log.error']);
  });

  it('redacts forbidden fields and registered secrets', () => {
    const redactor = new Redactor();
    redactor.register('awa-test-pat-abcdef');
    const { logger, sink } = setup({ redactor });

    logger.info('ado.request', {
      pat: 'awa-test-pat-abcdef',
      title: 'CONFIDENCIAL',
      note: 'using awa-test-pat-abcdef',
      ok: 'value',
    });

    expect(only(sink).fields).toEqual({ note: 'using [REDACTED]', ok: 'value' });
  });

  it('normalizes an invalid event to log.invalid_event', () => {
    const { logger, sink } = setup();

    logger.info('invalid event');

    expect(only(sink)).toMatchObject({
      level: 'warn',
      event: 'log.invalid_event',
      fields: { length: 13 },
    });
  });

  it('counts and drops invalid field types', () => {
    const { logger, sink } = setup();

    logger.info('log.test', {
      object: { nested: true } as never,
      array: [] as never,
      ok: 'value',
    });

    expect(only(sink).fields).toEqual({ ok: 'value', invalidFields: 2 });
  });

  it('truncates a line above the byte limit and marks it', () => {
    const { logger, sink } = setup({ maxLineBytes: 500 });

    logger.info('log.test', {
      first: 'x'.repeat(10_000),
      second: 'y'.repeat(10_000),
    });

    const record = only(sink);
    expect(record.truncated).toBe(true);
    expect(record.fields).toEqual({});
    expect(Buffer.byteLength(serializeRecord(record), 'utf8')).toBeLessThanOrEqual(500);
  });

  it('flushes the sink and closes idempotently', async () => {
    const { logger, sink } = setup();

    logger.info('log.before');
    await logger.flush();
    await logger.close();
    await logger.close();

    expect(sink.records.filter((record) => record.event === 'log.closed')).toHaveLength(1);

    logger.info('log.after');
    expect(sink.records.some((record) => record.event === 'log.after')).toBe(false);
  });

  it('shares the closed state with children', async () => {
    const { logger, sink } = setup();
    const child = logger.child({ component: 'child' });

    await logger.close();
    child.info('log.child.after');

    expect(sink.records.some((record) => record.event === 'log.child.after')).toBe(false);
  });

  it('supports registerSecret as an alias', () => {
    const { logger, sink } = setup();

    logger.registerSecret('secret-value');
    logger.info('log.test', { note: 'secret-value' });

    expect(only(sink).fields).toEqual({ note: '[REDACTED]' });
  });
});
