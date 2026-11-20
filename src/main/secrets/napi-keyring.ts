import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import { classifyKeyringFailure, KeyringError, type KeyringPort } from './keyring-port';

export type AsyncEntryClass = typeof import('@napi-rs/keyring').AsyncEntry;
export type KeyringModule = Pick<typeof import('@napi-rs/keyring'), 'AsyncEntry'>;

export interface NapiKeyringOptions {
  loadModule?: () => Promise<KeyringModule>;
}

/**
 * Único módulo que conhece o binding nativo. O import é lazy para não pagar o
 * custo no startup e para permitir que o app continue sem cofre.
 */
export class NapiKeyring implements KeyringPort {
  private entryClass: AsyncEntryClass | null = null;
  private loading: Promise<AsyncEntryClass> | null = null;

  constructor(
    private readonly logger: Logger,
    private readonly clock: Clock,
    private readonly options: NapiKeyringOptions = {},
  ) {}

  async setPassword(
    target: string,
    service: string,
    username: string,
    password: string,
  ): Promise<void> {
    const Entry = await this.load();
    const entry = Entry.withTarget(target, service, username);
    try {
      await entry.setPassword(password);
    } catch (error) {
      throw this.toKeyringError(error, 'io');
    }
  }

  async getPassword(target: string, service: string, username: string): Promise<string | null> {
    const Entry = await this.load();
    const entry = Entry.withTarget(target, service, username);
    try {
      return await entry.getPassword();
    } catch (error) {
      const failure = classifyKeyringFailure(error);
      if (failure.kind === 'not-found') {
        return null;
      }
      throw this.toKeyringError(error, 'io');
    }
  }

  async deletePassword(target: string, service: string, username: string): Promise<boolean> {
    const Entry = await this.load();
    const entry = Entry.withTarget(target, service, username);
    try {
      return await entry.deletePassword();
    } catch (error) {
      const failure = classifyKeyringFailure(error);
      if (failure.kind === 'not-found') {
        return false;
      }
      throw this.toKeyringError(error, 'io');
    }
  }

  private async load(): Promise<AsyncEntryClass> {
    if (this.entryClass) {
      return this.entryClass;
    }

    this.loading ??= this.importBinding();
    try {
      return await this.loading;
    } finally {
      this.loading = null;
    }
  }

  private async importBinding(): Promise<AsyncEntryClass> {
    const startedAt = this.clock.nowMonoMs();
    try {
      const loadModule = this.options.loadModule ?? (() => import('@napi-rs/keyring'));
      const module = await loadModule();
      this.entryClass = module.AsyncEntry;
      this.logger.info('secret.binding.loaded', {
        durationMs: this.clock.nowMonoMs() - startedAt,
      });
      return module.AsyncEntry;
    } catch (error) {
      this.logger.error('secret.binding.failed', {
        code: 'SECRET_UNAVAILABLE',
        durationMs: this.clock.nowMonoMs() - startedAt,
      });
      throw new KeyringError('unavailable', 'Cofre do Windows indisponível.', { cause: error });
    }
  }

  private toKeyringError(error: unknown, fallback: 'io' | 'unknown'): KeyringError {
    const failure = classifyKeyringFailure(error);
    const kind =
      failure.kind === 'not-found' || failure.kind === 'unknown' ? fallback : failure.kind;
    return new KeyringError(kind, failure.message, { cause: error });
  }
}
