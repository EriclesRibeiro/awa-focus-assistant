import type { LogLevel } from '@shared/contracts/logging';
import type { LogRecord } from './log-record';

export const DEFAULT_QUEUE_MAX = 10_000;

export interface DroppedCount {
  level: LogLevel;
  count: number;
}

export class LogQueue {
  private items: LogRecord[] = [];
  private readonly dropped = new Map<LogLevel, number>();

  constructor(private readonly max = DEFAULT_QUEUE_MAX) {}

  get size(): number {
    return this.items.length;
  }

  push(record: LogRecord): boolean {
    if (this.items.length < this.max) {
      this.items.push(record);
      return true;
    }

    if (record.level === 'warn' || record.level === 'error') {
      const index = this.items.findIndex((item) => item.level === 'debug' || item.level === 'info');
      if (index !== -1) {
        const removed = this.items[index];
        this.items.splice(index, 1);
        this.items.push(record);
        if (removed) {
          this.countDropped(removed.level);
        }
        return true;
      }
    }

    if (record.event !== 'log.dropped') {
      this.countDropped(record.level);
    }
    return false;
  }

  drainBatch(maxBytes: number, sizeOf: (record: LogRecord) => number): LogRecord[] {
    const batch: LogRecord[] = [];
    let bytes = 0;

    while (this.items.length > 0) {
      const next = this.items[0];
      if (!next) {
        break;
      }
      const nextBytes = sizeOf(next);
      if (batch.length > 0 && bytes + nextBytes > maxBytes) {
        break;
      }
      this.items.shift();
      batch.push(next);
      bytes += nextBytes;
    }

    return batch;
  }

  takeDropped(): DroppedCount[] {
    const counts: DroppedCount[] = [];
    for (const [level, count] of this.dropped) {
      if (count > 0) {
        counts.push({ level, count });
      }
    }
    this.dropped.clear();
    return counts;
  }

  clear(): void {
    this.items = [];
  }

  private countDropped(level: LogLevel): void {
    this.dropped.set(level, (this.dropped.get(level) ?? 0) + 1);
  }
}
