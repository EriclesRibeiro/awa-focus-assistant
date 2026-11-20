import type { LogFields, LogLevel } from '@shared/contracts/logging';

export interface LogRecord {
  ts: string;
  level: LogLevel;
  event: string;
  pid: number;
  appVersion: string;
  fields: LogFields;
  truncated?: boolean;
}

export const MAX_EVENT_LENGTH = 96;
export const EVENT_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;

export function isValidEvent(event: string): boolean {
  return (
    typeof event === 'string' &&
    event.length >= 1 &&
    event.length <= MAX_EVENT_LENGTH &&
    EVENT_PATTERN.test(event)
  );
}

export function serializeRecord(record: LogRecord): string {
  return `${JSON.stringify(record)}\n`;
}

export function recordBytes(record: LogRecord): number {
  return Buffer.byteLength(serializeRecord(record), 'utf8');
}
