import { basename, join } from 'node:path';
import type { LogFields, LogLevel } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { LogFileSystemPort } from './log-file-system';
import type { LogPaths } from './log-paths';
import { LogQueue } from './log-queue';
import { recordBytes, serializeRecord, type LogRecord } from './log-record';
import type { LogSink } from './log-sink';

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_RETENTION_DAYS = 7;
const DEFAULT_QUEUE_MAX = 10_000;
const DEFAULT_BATCH_BYTES = 65_536;
const DEFAULT_BATCH_INTERVAL_MS = 100;
const DEFAULT_FLUSH_TIMEOUT_MS = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LOG_FILE_PATTERN = /^awa(\.\d+)?\.log$/;

export interface FileLogSinkOptions {
  paths: LogPaths;
  fs: LogFileSystemPort;
  clock: Clock;
  appVersion: string;
  pid: number;
  maxBytes?: number;
  retentionDays?: number;
  queueMax?: number;
  batchBytes?: number;
  batchIntervalMs?: number;
  flushTimeoutMs?: number;
  stderr?: (message: string) => void;
}

export class FileLogSink implements LogSink {
  private readonly queue: LogQueue;
  private readonly maxBytes: number;
  private readonly retentionDays: number;
  private readonly batchBytes: number;
  private readonly batchIntervalMs: number;
  private readonly flushTimeoutMs: number;
  private readonly stderr: (message: string) => void;
  private readonly stderrKeys = new Set<string>();
  private readonly pendingInternal: LogRecord[] = [];
  private currentBytes: number | null = null;
  private lastPruneMono = Number.NEGATIVE_INFINITY;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<void> | null = null;
  private closing = false;
  private closed = false;

  constructor(private readonly options: FileLogSinkOptions) {
    this.queue = new LogQueue(options.queueMax ?? DEFAULT_QUEUE_MAX);
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
    this.batchBytes = options.batchBytes ?? DEFAULT_BATCH_BYTES;
    this.batchIntervalMs = options.batchIntervalMs ?? DEFAULT_BATCH_INTERVAL_MS;
    this.flushTimeoutMs = options.flushTimeoutMs ?? DEFAULT_FLUSH_TIMEOUT_MS;
    this.stderr =
      options.stderr ??
      ((message: string) => {
        process.stderr.write(`${message}\n`);
      });
  }

  write(record: LogRecord): void {
    if (this.closed || this.closing) {
      return;
    }
    this.queue.push(record);
    this.schedule();
  }

  pending(): number {
    return this.queue.size + this.pendingInternal.length;
  }

  async flush(): Promise<void> {
    this.clearTimer();
    while (this.queue.size > 0 || this.pendingInternal.length > 0 || this.draining) {
      if (this.draining) {
        await this.draining;
        continue;
      }
      await this.drainNow();
    }
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }

    this.closing = true;
    this.clearTimer();
    const timeout = new Promise<void>((resolve) => {
      const handle = setTimeout(resolve, this.flushTimeoutMs);
      handle.unref?.();
    });

    try {
      await Promise.race([this.flush(), timeout]);
    } finally {
      this.closed = true;
      this.closing = false;
    }
  }

  private schedule(): void {
    if (this.timer || this.draining) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.drainNow();
    }, this.batchIntervalMs);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private drainNow(): Promise<void> {
    if (this.draining) {
      return this.draining;
    }

    this.draining = this.drainLoop()
      .catch((error: unknown) => {
        this.markDegraded('drain', error);
      })
      .finally(() => {
        this.draining = null;
      });
    return this.draining;
  }

  private async drainLoop(): Promise<void> {
    while (this.queue.size > 0) {
      const batch = this.queue.drainBatch(this.batchBytes, recordBytes);
      if (batch.length === 0) {
        break;
      }

      await this.appendBatch(batch, true);
      this.reportDropped();
    }

    if (this.pendingInternal.length > 0) {
      const internal = this.pendingInternal.splice(0);
      await this.appendBatch(internal, false);
    }
  }

  private reportDropped(): void {
    for (const dropped of this.queue.takeDropped()) {
      this.pendingInternal.push(
        this.internalRecord('warn', 'log.dropped', {
          count: dropped.count,
          level: dropped.level,
        }),
      );
    }
  }

  private async appendBatch(batch: readonly LogRecord[], allowRotate: boolean): Promise<void> {
    if (!(await this.ensureReady())) {
      return;
    }

    let chunk: LogRecord[] = [];
    let chunkBytes = 0;

    for (const record of batch) {
      const bytes = recordBytes(record);
      const base = this.currentBytes;
      if (
        allowRotate &&
        base !== null &&
        (base > 0 || chunkBytes > 0) &&
        base + chunkBytes + bytes > this.maxBytes
      ) {
        if (chunk.length > 0) {
          await this.writeChunk(chunk, chunkBytes);
          chunk = [];
          chunkBytes = 0;
        }
        if (this.currentBytes !== null && this.currentBytes > 0) {
          await this.rotate();
        }
      }

      chunk.push(record);
      chunkBytes += bytes;
    }

    if (chunk.length > 0) {
      await this.writeChunk(chunk, chunkBytes);
    }
  }

  private async writeChunk(chunk: readonly LogRecord[], bytes: number): Promise<void> {
    const text = chunk.map(serializeRecord).join('');

    try {
      await this.options.fs.appendFile(this.options.paths.current, text);
      this.currentBytes = (this.currentBytes ?? 0) + bytes;
    } catch (error) {
      this.currentBytes = null;
      this.markDegraded('append', error);
    }
  }

  private async ensureReady(): Promise<boolean> {
    if (this.currentBytes !== null) {
      await this.maybePrune();
      return true;
    }

    try {
      await this.options.fs.mkdir(this.options.paths.dir, { recursive: true });
      try {
        this.currentBytes = (await this.options.fs.stat(this.options.paths.current)).size;
      } catch (error) {
        if (isMissingFile(error)) {
          this.currentBytes = 0;
        } else {
          throw error;
        }
      }
      await this.maybePrune();
      return true;
    } catch (error) {
      this.markDegraded('ready', error);
      return false;
    }
  }

  private async maybePrune(): Promise<void> {
    const now = this.options.clock.nowMonoMs();
    if (now - this.lastPruneMono < DAY_MS) {
      return;
    }
    this.lastPruneMono = now;
    await this.prune();
  }

  private async prune(): Promise<void> {
    const cutoff = Date.parse(this.options.clock.nowUtc()) - this.retentionDays * DAY_MS;
    let removed = 0;
    let oldest: number | null = null;

    try {
      const entries = await this.options.fs.readdir(this.options.paths.dir);
      for (const entry of entries) {
        if (!LOG_FILE_PATTERN.test(entry)) {
          continue;
        }
        const path = join(this.options.paths.dir, entry);
        if (path === this.options.paths.current) {
          continue;
        }

        const info = await this.options.fs.stat(path);
        if (info.mtimeMs < cutoff) {
          await this.options.fs.unlink(path);
          removed += 1;
          oldest = oldest === null ? info.mtimeMs : Math.min(oldest, info.mtimeMs);
        }
      }
    } catch (error) {
      this.warnStderr('prune', `retention failed: ${errorCode(error)}`);
      return;
    }

    if (removed > 0) {
      this.enqueueInternal('info', 'log.retention.removed', {
        count: removed,
        oldestAtUtc: oldest === null ? undefined : new Date(oldest).toISOString(),
      });
    }
  }

  private async rotate(): Promise<void> {
    const bytes = this.currentBytes ?? 0;
    const archived = this.options.paths.archived;
    const first = archived[0];

    try {
      const last = archived[archived.length - 1];
      if (last && (await this.options.fs.exists(last))) {
        await this.options.fs.unlink(last);
      }

      for (let index = archived.length - 1; index > 0; index -= 1) {
        const from = archived[index - 1];
        const to = archived[index];
        if (from && to && (await this.options.fs.exists(from))) {
          await this.options.fs.rename(from, to);
        }
      }

      if (first && (await this.options.fs.exists(this.options.paths.current))) {
        await this.options.fs.rename(this.options.paths.current, first);
      }

      this.currentBytes = 0;
      this.enqueueInternal('info', 'log.rotated', {
        from: basename(this.options.paths.current),
        to: first ? basename(first) : '',
        bytes,
      });
      await this.prune();
    } catch (error) {
      this.warnStderr('rotate', `rotate failed: ${errorCode(error)}`);
    }
  }

  private enqueueInternal(level: LogLevel, event: string, fields: LogFields): void {
    this.pendingInternal.push(this.internalRecord(level, event, fields));
    if (!this.closed && !this.closing) {
      this.schedule();
    }
  }

  private internalRecord(level: LogLevel, event: string, fields: LogFields): LogRecord {
    return {
      ts: this.options.clock.nowUtc(),
      level,
      event,
      pid: this.options.pid,
      appVersion: this.options.appVersion,
      fields,
    };
  }

  private markDegraded(key: string, error: unknown): void {
    this.warnStderr(key, `disabled: ${errorCode(error)}`);
  }

  private warnStderr(key: string, message: string): void {
    if (this.stderrKeys.has(key)) {
      return;
    }
    this.stderrKeys.add(key);
    this.stderr(`awa logger ${message}`);
  }
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

function errorCode(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return 'EIO';
}
