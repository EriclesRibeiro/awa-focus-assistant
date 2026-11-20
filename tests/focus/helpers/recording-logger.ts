import type { LogFields, Logger } from '@main/focus/ports';

export interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  event: string;
  fields: LogFields;
}

export class RecordingLogger implements Logger {
  constructor(
    private readonly entries: LogEntry[] = [],
    private readonly baseFields: LogFields = {},
  ) {}

  get records(): readonly LogEntry[] {
    return this.entries;
  }

  debug(event: string, fields: LogFields = {}): void {
    this.entries.push({ level: 'debug', event, fields: { ...this.baseFields, ...fields } });
  }

  info(event: string, fields: LogFields = {}): void {
    this.entries.push({ level: 'info', event, fields: { ...this.baseFields, ...fields } });
  }

  warn(event: string, fields: LogFields = {}): void {
    this.entries.push({ level: 'warn', event, fields: { ...this.baseFields, ...fields } });
  }

  error(event: string, fields: LogFields = {}): void {
    this.entries.push({ level: 'error', event, fields: { ...this.baseFields, ...fields } });
  }

  child(fields: LogFields): Logger {
    return new RecordingLogger(this.entries, { ...this.baseFields, ...fields });
  }
}
