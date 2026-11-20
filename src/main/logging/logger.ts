import type { LogFields, LogLevel, Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import { isValidEvent, recordBytes, type LogRecord } from './log-record';
import type { LogSink } from './log-sink';
import { Redactor } from './redactor';

const DEFAULT_MAX_LINE_BYTES = 8192;

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface AwaLoggerOptions {
  level: LogLevel;
  sink: LogSink;
  redactor: Redactor;
  clock: Clock;
  appVersion: string;
  pid: number;
  maxLineBytes?: number;
}

interface LoggerState {
  closed: boolean;
  closing: boolean;
  createdAtMono: number;
}

export class AwaLogger implements Logger {
  private readonly maxLineBytes: number;

  private constructor(
    private readonly options: AwaLoggerOptions,
    private readonly context: LogFields,
    private readonly state: LoggerState,
  ) {
    this.maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  }

  static create(options: AwaLoggerOptions): AwaLogger {
    return new AwaLogger(
      options,
      {},
      {
        closed: false,
        closing: false,
        createdAtMono: options.clock.nowMonoMs(),
      },
    );
  }

  debug(event: string, fields?: LogFields): void {
    this.emit('debug', event, fields);
  }

  info(event: string, fields?: LogFields): void {
    this.emit('info', event, fields);
  }

  warn(event: string, fields?: LogFields): void {
    this.emit('warn', event, fields);
  }

  error(event: string, fields?: LogFields): void {
    this.emit('error', event, fields);
  }

  child(fields: LogFields): Logger {
    return new AwaLogger(this.options, { ...this.context, ...fields }, this.state);
  }

  register(value: string): void {
    this.options.redactor.register(value);
  }

  registerSecret(value: string): void {
    this.register(value);
  }

  flush(): Promise<void> {
    return this.options.sink.flush();
  }

  async close(): Promise<void> {
    if (this.state.closed || this.state.closing) {
      return;
    }

    this.state.closing = true;
    try {
      this.emit('info', 'log.closed', {
        durationMs: this.options.clock.nowMonoMs() - this.state.createdAtMono,
        pending: this.options.sink.pending(),
      });
      await this.options.sink.close();
    } finally {
      this.state.closed = true;
      this.state.closing = false;
    }
  }

  private emit(level: LogLevel, event: string, fields?: LogFields): void {
    if (this.state.closed || LEVEL_ORDER[level] < LEVEL_ORDER[this.options.level]) {
      return;
    }

    const validEvent = typeof event === 'string' && isValidEvent(event);
    const redacted = this.options.redactor.redact({ ...this.context, ...fields });
    const record: LogRecord = {
      ts: this.options.clock.nowUtc(),
      level: validEvent ? level : 'warn',
      event: validEvent ? event : 'log.invalid_event',
      pid: this.options.pid,
      appVersion: this.options.appVersion,
      fields: redacted.fields,
    };

    if (!validEvent) {
      record.fields.length = typeof event === 'string' ? event.length : 0;
    }
    if (redacted.invalidFields > 0) {
      record.fields.invalidFields = redacted.invalidFields;
    }

    this.enforceLineLimit(record);
    this.options.sink.write(record);
  }

  private enforceLineLimit(record: LogRecord): void {
    if (recordBytes(record) <= this.maxLineBytes) {
      return;
    }

    record.truncated = true;
    const entries = Object.entries(record.fields);
    while (entries.length > 0) {
      let largestIndex = 0;
      let largestSize = -1;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const size = entry ? (JSON.stringify(entry[1])?.length ?? 0) : 0;
        if (size > largestSize) {
          largestSize = size;
          largestIndex = index;
        }
      }
      entries.splice(largestIndex, 1);
      record.fields = Object.fromEntries(entries);
      if (recordBytes(record) <= this.maxLineBytes) {
        return;
      }
    }
  }
}
