import { describe, expect, it } from 'vitest';
import {
  isValidEvent,
  recordBytes,
  serializeRecord,
  type LogRecord,
} from '@main/logging/log-record';

function record(overrides: Partial<LogRecord> = {}): LogRecord {
  return {
    ts: '2026-11-20T12:00:00.000Z',
    level: 'info',
    event: 'log.test',
    pid: 1234,
    appVersion: '0.1.0',
    fields: { value: 1 },
    ...overrides,
  };
}

describe('log-record', () => {
  it('validates event names', () => {
    expect(isValidEvent('log.started')).toBe(true);
    expect(isValidEvent('log.invalid_event')).toBe(true);
    expect(isValidEvent('focus.session.started')).toBe(true);
    expect(isValidEvent('ado.v1')).toBe(true);
    expect(isValidEvent('single')).toBe(false);
    expect(isValidEvent('Log.started')).toBe(false);
    expect(isValidEvent('log.')).toBe(false);
    expect(isValidEvent('1log.started')).toBe(false);
    expect(isValidEvent('')).toBe(false);
    expect(isValidEvent(`log.${'a'.repeat(100)}`)).toBe(false);
    expect(isValidEvent(42 as never)).toBe(false);
  });

  it('serializes one JSON object per line', () => {
    const value = record();
    const line = serializeRecord(value);

    expect(line.endsWith('\n')).toBe(true);
    expect(line.split('\n').filter(Boolean)).toHaveLength(1);
    expect(JSON.parse(line)).toEqual(value);
    expect(recordBytes(value)).toBe(Buffer.byteLength(line, 'utf8'));
  });
});
