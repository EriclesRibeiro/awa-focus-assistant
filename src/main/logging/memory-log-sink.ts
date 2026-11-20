import type { LogRecord } from './log-record';
import type { LogSink } from './log-sink';

export class MemoryLogSink implements LogSink {
  private readonly entries: LogRecord[] = [];
  private closed = false;

  get records(): readonly LogRecord[] {
    return this.entries;
  }

  write(record: LogRecord): void {
    if (this.closed) {
      return;
    }
    this.entries.push(record);
  }

  pending(): number {
    return 0;
  }

  flush(): Promise<void> {
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}
