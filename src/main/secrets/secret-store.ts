import type { SecretScope } from '@shared/domain/secret';
import type { LogFields, Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import { classifyKeyringFailure, type KeyringFailureKind, type KeyringPort } from './keyring-port';
import { SecretError, type SecretErrorCode } from './secret-errors';
import type { SecretRedactor } from './secret-redaction';
import {
  buildSecretTarget,
  DEFAULT_SECRET_TARGET_OPTIONS,
  hasControlChars,
  type SecretTargetOptions,
} from './secret-scope';

export interface SecretStoreOptions {
  keyring: KeyringPort;
  redactor: SecretRedactor;
  logger: Logger;
  clock: Clock;
  target?: Partial<SecretTargetOptions>;
  maxPatLength?: number;
  lockTimeoutMs?: number;
  slowThresholdMs?: number;
}

export type SecretOperation = 'write' | 'read' | 'delete';

const DEFAULT_MAX_PAT_LENGTH = 512;
const DEFAULT_LOCK_TIMEOUT_MS = 10_000;
const DEFAULT_SLOW_THRESHOLD_MS = 50;

export function normalizePat(pat: string, maxLength = DEFAULT_MAX_PAT_LENGTH): string {
  if (typeof pat !== 'string') {
    throw new SecretError('SECRET_INVALID_INPUT', 'PAT inválido.');
  }

  const value = pat.trim();
  if (value.length < 1 || value.length > maxLength) {
    throw new SecretError('SECRET_INVALID_INPUT', 'PAT inválido.');
  }
  if (hasControlChars(value)) {
    throw new SecretError('SECRET_INVALID_INPUT', 'PAT inválido.');
  }

  return value;
}

/**
 * Fachada do Windows Credential Manager. Serializa operações por alvo, não
 * mantém cache e nunca devolve o PAT em logs ou mensagens de erro.
 */
export class SecretStore {
  private readonly locks = new Map<string, Promise<void>>();
  private readonly targetOptions: SecretTargetOptions;
  private readonly maxPatLength: number;
  private readonly lockTimeoutMs: number;
  private readonly slowThresholdMs: number;

  constructor(private readonly options: SecretStoreOptions) {
    this.targetOptions = { ...DEFAULT_SECRET_TARGET_OPTIONS, ...options.target };
    this.maxPatLength = options.maxPatLength ?? DEFAULT_MAX_PAT_LENGTH;
    this.lockTimeoutMs = options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
    this.slowThresholdMs = options.slowThresholdMs ?? DEFAULT_SLOW_THRESHOLD_MS;
  }

  async savePat(scope: SecretScope, pat: string): Promise<void> {
    const startedAt = this.options.clock.nowMonoMs();
    let target: ReturnType<typeof buildSecretTarget>;
    let value: string;

    try {
      target = buildSecretTarget(scope, this.targetOptions);
      value = normalizePat(pat, this.maxPatLength);
    } catch (error) {
      const secretError = this.asInputError(error);
      this.options.logger.warn('secret.write.failed', { code: secretError.code });
      throw secretError;
    }

    try {
      await this.withLock(target.target, 'SECRET_WRITE_FAILED', async () => {
        await this.options.keyring.setPassword(
          target.target,
          target.service,
          target.username,
          value,
        );
      });
      this.options.redactor.register(value);
      this.options.logger.info('secret.write.succeeded', {
        targetKey: target.scopeKey,
        durationMs: this.duration(startedAt),
        ...this.slowField(startedAt),
      });
    } catch (error) {
      throw this.fail('write', target.scopeKey, error, startedAt);
    }
  }

  async readPat(scope: SecretScope): Promise<string | null> {
    const startedAt = this.options.clock.nowMonoMs();
    let target: ReturnType<typeof buildSecretTarget>;

    try {
      target = buildSecretTarget(scope, this.targetOptions);
    } catch (error) {
      const secretError = this.asInputError(error);
      this.options.logger.warn('secret.read.failed', { code: secretError.code });
      throw secretError;
    }

    try {
      const pat = await this.withLock(target.target, 'SECRET_READ_FAILED', async () =>
        this.options.keyring.getPassword(target.target, target.service, target.username),
      );

      if (pat === null || pat.trim().length === 0) {
        this.options.logger.debug('secret.read.succeeded', {
          targetKey: target.scopeKey,
          found: false,
          durationMs: this.duration(startedAt),
          ...this.slowField(startedAt),
        });
        return null;
      }

      this.options.redactor.register(pat);
      this.options.logger.debug('secret.read.succeeded', {
        targetKey: target.scopeKey,
        found: true,
        durationMs: this.duration(startedAt),
        ...this.slowField(startedAt),
      });
      return pat;
    } catch (error) {
      throw this.fail('read', target.scopeKey, error, startedAt);
    }
  }

  async hasPat(scope: SecretScope): Promise<boolean> {
    return (await this.readPat(scope)) !== null;
  }

  async deletePat(scope: SecretScope): Promise<boolean> {
    const startedAt = this.options.clock.nowMonoMs();
    let target: ReturnType<typeof buildSecretTarget>;

    try {
      target = buildSecretTarget(scope, this.targetOptions);
    } catch (error) {
      const secretError = this.asInputError(error);
      this.options.logger.warn('secret.delete.failed', { code: secretError.code });
      throw secretError;
    }

    try {
      const removed = await this.withLock(target.target, 'SECRET_DELETE_FAILED', async () =>
        this.options.keyring.deletePassword(target.target, target.service, target.username),
      );
      this.options.logger.info('secret.delete.succeeded', {
        targetKey: target.scopeKey,
        found: removed,
        durationMs: this.duration(startedAt),
        ...this.slowField(startedAt),
      });
      return removed;
    } catch (error) {
      throw this.fail('delete', target.scopeKey, error, startedAt);
    }
  }

  private withLock<T>(
    key: string,
    failureCode: SecretErrorCode,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.locks.set(key, tail);

    return (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const acquired = await new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), this.lockTimeoutMs);
          timer.unref?.();
          void previous.then(() => resolve(true));
        });
        if (!acquired) {
          throw new SecretError(failureCode, 'Tempo de espera pelo cofre excedido.');
        }
        return await operation();
      } finally {
        if (timer) {
          clearTimeout(timer);
        }
        release();
        if (this.locks.get(key) === tail) {
          this.locks.delete(key);
        }
      }
    })();
  }

  private fail(
    operation: SecretOperation,
    targetKey: string,
    error: unknown,
    startedAt: number,
  ): SecretError {
    const failure = classifyKeyringFailure(error);
    const secretError =
      error instanceof SecretError
        ? error
        : new SecretError(this.codeFor(operation, failure.kind), this.messageFor(operation), {
            cause: error,
          });
    const fields: LogFields = {
      targetKey,
      code: secretError.code,
      durationMs: this.duration(startedAt),
      ...this.slowField(startedAt),
    };
    if (!(error instanceof SecretError)) {
      fields.keyringKind = failure.kind;
    }

    this.options.logger.error(`secret.${operation}.failed`, fields);
    return secretError;
  }

  private asInputError(error: unknown): SecretError {
    if (error instanceof SecretError) {
      return error;
    }
    return new SecretError('SECRET_INVALID_INPUT', 'Entrada inválida para o cofre.');
  }

  private codeFor(operation: SecretOperation, kind: KeyringFailureKind): SecretErrorCode {
    if (kind === 'unavailable') {
      return 'SECRET_UNAVAILABLE';
    }
    if (kind === 'ambiguous') {
      return 'SECRET_AMBIGUOUS';
    }
    if (kind === 'invalid-input') {
      return 'SECRET_INVALID_INPUT';
    }
    if (operation === 'write') {
      return 'SECRET_WRITE_FAILED';
    }
    if (operation === 'read') {
      return 'SECRET_READ_FAILED';
    }
    return 'SECRET_DELETE_FAILED';
  }

  private messageFor(operation: SecretOperation): string {
    if (operation === 'write') {
      return 'Falha ao gravar o PAT.';
    }
    if (operation === 'read') {
      return 'Falha ao ler o PAT.';
    }
    return 'Falha ao remover o PAT.';
  }

  private duration(startedAt: number): number {
    return this.options.clock.nowMonoMs() - startedAt;
  }

  private slowField(startedAt: number): LogFields {
    return this.duration(startedAt) > this.slowThresholdMs ? { slow: true } : {};
  }
}
