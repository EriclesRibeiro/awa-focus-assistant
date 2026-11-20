import { describe, expect, it } from 'vitest';
import type { LogLevel } from '@shared/contracts/logging';
import { LogQueue } from '@main/logging/log-queue';
import type { LogRecord } from '@main/logging/log-record';

function record(level: LogLevel, event = 'log.test'): LogRecord {
  return {
    ts: '2026-11-20T12:00:00.000Z',
    level,
    event,
    pid: 1,
    appVersion: '0.1.0',
    fields: {},
  };
}

describe('LogQueue', () => {
  it('keeps low-severity records until the limit and drops the oldest for warn', () => {
    const queue = new LogQueue(2);
    const first = record('info');
    const second = record('info');
    const third = record('error');

    expect(queue.push(first)).toBe(true);
    expect(queue.push(second)).toBe(true);
    expect(queue.push(third)).toBe(true);
    expect(queue.size).toBe(2);
    expect(queue.takeDropped()).toEqual([{ level: 'info', count: 1 }]);

    const drained = queue.drainBatch(1000, () => 1);
    expect(drained).toEqual([second, third]);
  });

  it('drops a new low-severity record when the queue is full of errors', () => {
    const queue = new LogQueue(2);
    queue.push(record('error'));
    queue.push(record('error'));

    expect(queue.push(record('info'))).toBe(false);
    expect(queue.size).toBe(2);
    expect(queue.takeDropped()).toEqual([{ level: 'info', count: 1 }]);
  });

  it('drops a new error when there is no low-severity record to evict', () => {
    const queue = new LogQueue(2);
    queue.push(record('error'));
    queue.push(record('error'));

    expect(queue.push(record('error'))).toBe(false);
    expect(queue.takeDropped()).toEqual([{ level: 'error', count: 1 }]);
  });

  it('does not count the internal log.dropped record as a drop', () => {
    const queue = new LogQueue(1);
    queue.push(record('error'));

    expect(queue.push(record('warn', 'log.dropped'))).toBe(false);
    expect(queue.takeDropped()).toEqual([]);
  });

  it('drains batches by size and always takes at least one record', () => {
    const queue = new LogQueue();
    const records = Array.from({ length: 3 }, () => record('info'));
    records.forEach((item) => queue.push(item));

    const firstBatch = queue.drainBatch(25, () => 10);
    expect(firstBatch).toHaveLength(2);
    expect(queue.size).toBe(1);

    const big = record('info');
    queue.push(big);
    expect(queue.drainBatch(5, () => 10)).toEqual([records[2]]);
  });

  it('clears the queue', () => {
    const queue = new LogQueue();
    queue.push(record('info'));
    queue.clear();

    expect(queue.size).toBe(0);
    expect(queue.takeDropped()).toEqual([]);
  });
});
