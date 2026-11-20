import { randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ZodType } from 'zod';
import type { Clock, Logger } from '../focus/ports';
import { StoreError } from './errors';
import type { FileSystemPort } from './file-system';
import { isNodeErrorCode } from './file-system';
import { migrateDoc, type MigrationFile } from './migrations';

export type ReadOutcome<T> =
  | { kind: 'ok'; value: T; source: 'main' | 'backup' }
  | { kind: 'missing' }
  | { kind: 'empty' }
  | { kind: 'too-new'; version: number }
  | { kind: 'too-large'; bytes: number };

export interface AtomicJsonFileOptions<T> {
  path: string;
  file: 'state' | 'sessions' | 'cache';
  migrationFile: MigrationFile;
  schema: ZodType<T>;
  currentVersion: number;
  maxBytes: number;
  fs: FileSystemPort;
  clock: Clock;
  logger: Logger;
  quarantineDir: string;
  renameRetries: number;
  renameRetryDelayMs: number;
}

class InvalidFileError extends Error {}

export class AtomicJsonFile<T> {
  private fsyncWarned = false;
  private promotionFailedFlag = false;

  constructor(private readonly options: AtomicJsonFileOptions<T>) {}

  get promotionFailed(): boolean {
    return this.promotionFailedFlag;
  }

  async read(): Promise<ReadOutcome<T>> {
    const main = this.options.path;
    const backup = `${main}.bak`;

    if (!(await this.options.fs.exists(main))) {
      if (!(await this.options.fs.exists(backup))) {
        return { kind: 'missing' };
      }
      return this.readAndPromoteBackup();
    }

    const mainOutcome = await this.readPath(main);
    if (mainOutcome.kind !== 'empty') {
      return mainOutcome;
    }

    await this.quarantine(main);
    if (!(await this.options.fs.exists(backup))) {
      return { kind: 'empty' };
    }
    return this.readAndPromoteBackup();
  }

  async readBackup(): Promise<ReadOutcome<T>> {
    const backup = `${this.options.path}.bak`;
    if (!(await this.options.fs.exists(backup))) {
      return { kind: 'missing' };
    }

    const outcome = await this.readPath(backup);
    if (outcome.kind === 'ok') {
      return { kind: 'ok', value: outcome.value, source: 'backup' };
    }
    if (outcome.kind === 'too-large' || outcome.kind === 'too-new') {
      return outcome;
    }

    await this.quarantine(backup);
    return { kind: 'empty' };
  }

  async quarantineMain(): Promise<void> {
    await this.quarantine(this.options.path);
  }

  async write(value: T, options: { rotate?: boolean; reason?: string } = {}): Promise<void> {
    const rotate = options.rotate ?? true;
    const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
    if (bytes.length > this.options.maxBytes) {
      throw new StoreError(
        'STORE_FILE_TOO_LARGE',
        `${this.options.file} excede o limite de ${this.options.maxBytes} bytes.`,
      );
    }

    const path = this.options.path;
    const dir = dirname(path);
    const backup = `${path}.bak`;
    const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
    const startedAt = this.options.clock.nowMonoMs();

    await this.options.fs.mkdir(dir, { recursive: true });

    let handle: Awaited<ReturnType<FileSystemPort['open']>> | null = null;
    try {
      handle = await this.options.fs.open(tmp, 'wx');
      await handle.write(bytes);
      try {
        await handle.sync();
      } catch (error) {
        if (
          isNodeErrorCode(error, 'EINVAL') ||
          isNodeErrorCode(error, 'ENOTSUP') ||
          isNodeErrorCode(error, 'EPERM')
        ) {
          if (!this.fsyncWarned) {
            this.fsyncWarned = true;
            this.options.logger.warn('store.write.fsync.unsupported', {
              file: this.options.file,
            });
          }
        } else {
          throw error;
        }
      }
    } catch (error) {
      try {
        await handle?.close();
      } catch {
        // best effort
      }
      await this.options.fs.unlink(tmp).catch(() => undefined);
      throw this.writeError(error);
    } finally {
      try {
        await handle?.close();
      } catch {
        // best effort
      }
    }

    try {
      if (rotate && (await this.options.fs.exists(path))) {
        await this.renameWithRetry(path, backup);
      }
      await this.renameWithRetry(tmp, path);
      this.options.logger.debug('store.write.completed', {
        file: this.options.file,
        bytes: bytes.length,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
        reason: options.reason,
      });
    } catch (error) {
      await this.options.fs.unlink(tmp).catch(() => undefined);
      if (!(await this.options.fs.exists(path)) && (await this.options.fs.exists(backup))) {
        await this.options.fs.rename(backup, path).catch(() => undefined);
      }
      throw this.writeError(error);
    }
  }

  private async readAndPromoteBackup(): Promise<ReadOutcome<T>> {
    const backupOutcome = await this.readBackup();
    if (backupOutcome.kind !== 'ok') {
      return backupOutcome;
    }

    try {
      await this.write(backupOutcome.value, { rotate: false, reason: 'backup-promotion' });
      this.promotionFailedFlag = false;
      this.options.logger.warn('store.backup.restored', {
        file: this.options.file,
      });
    } catch {
      this.promotionFailedFlag = true;
      this.options.logger.error('store.backup.promotion_failed', {
        file: this.options.file,
      });
    }

    return { kind: 'ok', value: backupOutcome.value, source: 'backup' };
  }

  private async readPath(path: string): Promise<ReadOutcome<T>> {
    try {
      const stat = await this.options.fs.stat(path);
      if (stat.size > this.options.maxBytes) {
        return { kind: 'too-large', bytes: stat.size };
      }

      const raw = await this.options.fs.readFile(path);
      const parsed = this.parse(raw);
      if (parsed.kind === 'too-new') {
        return parsed;
      }
      return { kind: 'ok', value: parsed.value, source: 'main' };
    } catch (error) {
      if (error instanceof InvalidFileError) {
        return { kind: 'empty' };
      }
      if (isNodeErrorCode(error, 'ENOENT')) {
        return { kind: 'missing' };
      }
      throw new StoreError('STORE_READ_FAILED', 'Falha ao ler o store.', { cause: error });
    }
  }

  private parse(raw: Buffer): { kind: 'ok'; value: T } | { kind: 'too-new'; version: number } {
    let json: unknown;
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new InvalidFileError('JSON inválido');
    }

    if (typeof json !== 'object' || json === null) {
      throw new InvalidFileError('Documento não é um objeto');
    }

    const version = (json as { schemaVersion?: unknown }).schemaVersion;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw new InvalidFileError('schemaVersion inválido');
    }
    if (version > this.options.currentVersion) {
      return { kind: 'too-new', version };
    }

    const migrated =
      version < this.options.currentVersion
        ? migrateDoc(this.options.migrationFile, json, version)
        : json;

    try {
      return { kind: 'ok', value: this.options.schema.parse(migrated) };
    } catch {
      throw new InvalidFileError('Schema inválido');
    }
  }

  private async quarantine(path: string): Promise<void> {
    if (!(await this.options.fs.exists(path))) {
      return;
    }

    await this.options.fs.mkdir(this.options.quarantineDir, { recursive: true });
    const stamp = this.options.clock.nowUtc().replace(/[:.]/g, '-').replace('Z', '');
    const base = basename(path);
    let target = join(this.options.quarantineDir, `${base}-${stamp}.json`);
    let counter = 1;
    while (await this.options.fs.exists(target)) {
      target = join(this.options.quarantineDir, `${base}-${stamp}-${counter}.json`);
      counter += 1;
    }

    try {
      await this.options.fs.rename(path, target);
      this.options.logger.warn('store.quarantine', {
        file: this.options.file,
        target: basename(target),
      });
    } catch (error) {
      throw new StoreError('STORE_QUARANTINE_FAILED', 'Falha ao mover arquivo para quarentena.', {
        cause: error,
      });
    }
  }

  private async renameWithRetry(from: string, to: string): Promise<void> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.options.renameRetries; attempt += 1) {
      try {
        await this.options.fs.rename(from, to);
        return;
      } catch (error) {
        lastError = error;
        const retryable =
          isNodeErrorCode(error, 'EPERM') ||
          isNodeErrorCode(error, 'EBUSY') ||
          isNodeErrorCode(error, 'EACCES');
        if (!retryable || attempt === this.options.renameRetries) {
          throw error;
        }
        await delay(this.options.renameRetryDelayMs);
      }
    }

    throw lastError;
  }

  private writeError(error: unknown): StoreError {
    if (error instanceof StoreError) {
      return error;
    }
    return new StoreError('STORE_WRITE_FAILED', `Falha ao gravar ${this.options.file}.`, {
      cause: error,
    });
  }
}
