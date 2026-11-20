import { describe, expect, it } from 'vitest';
import { MemoryLogSink } from '@main/logging/memory-log-sink';
import type { LogRecord } from '@main/logging/log-record';

const record: LogRecord = {
  ts: '2026-11-20T12:00:00.000Z',
  level: 'info',
  event: 'log.test',
  pid: 1,
  appVersion: '0.1.0',
  fields: {},
};

describe('MemoryLogSink', () => {
  it('captures records until it is closed', async () => {
    const sink = new MemoryLogSink();
    sink.write(record);
    expect(sink.records).toEqual([record]);
    expect(sink.pending()).toBe(0);

    await sink.flush();
    await sink.close();
    sink.write({ ...record, event: 'log.after' });

    expect(sink.records).toEqual([record]);
  });
});
