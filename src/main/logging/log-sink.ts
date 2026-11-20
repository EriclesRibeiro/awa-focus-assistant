import type { LogRecord } from './log-record';

export interface LogSink {
  write(record: LogRecord): void;
  pending(): number;
  flush(): Promise<void>;
  close(): Promise<void>;
}
