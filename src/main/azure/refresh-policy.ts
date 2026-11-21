import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { AdoWarning, CacheView, RefreshReason, RefreshResult } from '@shared/domain/ado';
import type { ConnectionManager } from './connection';
import { AdoError, errorMessage, warning } from './errors';

export interface RefreshCoordinatorOptions {
  connection: ConnectionManager;
  logger: Logger;
  clock: Clock;
  minIntervalMs: number;
  cache: () => CacheView;
  fetchAndCommit: (reason: RefreshReason) => Promise<RefreshResult>;
  onError: (error: unknown) => RefreshResult;
}

export function cacheRefreshResult(cache: CacheView, cacheWarning?: AdoWarning): RefreshResult {
  return {
    source: 'cache',
    items: cache.items,
    fetchedAtUtc: cache.fetchedAtUtc,
    stale: cache.stale,
    warnings: cacheWarning ? [cacheWarning] : [],
  };
}

export class RefreshCoordinator {
  private inFlight: Promise<RefreshResult> | null = null;
  private lastSuccessAtMono: number | null = null;
  private nextAllowedAtMono: number | null = null;
  private closed = false;

  constructor(private readonly options: RefreshCoordinatorOptions) {}

  async refresh(reason: RefreshReason): Promise<RefreshResult> {
    if (this.closed) {
      return cacheRefreshResult(
        this.options.cache(),
        warning('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), 'reconnect', 'info'),
      );
    }

    const status = this.options.connection.view().status;
    if (status !== 'connected' && status !== 'offline') {
      this.options.logger.debug('ado.refresh.skipped', {
        reason,
        why: status,
      });
      return cacheRefreshResult(this.options.cache(), this.statusWarning(status));
    }

    if (this.inFlight) {
      this.options.logger.debug('ado.refresh.skipped', {
        reason,
        why: 'single-flight',
      });
      return this.inFlight;
    }

    const now = this.options.clock.nowMonoMs();
    if (this.nextAllowedAtMono !== null && now < this.nextAllowedAtMono) {
      this.options.logger.debug('ado.refresh.skipped', {
        reason,
        why: 'rate-limited',
      });
      const nextAllowedAtUtc = this.options.connection.view().nextRefreshAllowedAtUtc;
      return cacheRefreshResult(
        this.options.cache(),
        warning('ADO_RATE_LIMITED', errorMessage('ADO_RATE_LIMITED'), 'retry', 'warn', {
          retryAfterUtc: nextAllowedAtUtc,
        }),
      );
    }

    if (
      (reason === 'open' || reason === 'expand') &&
      this.lastSuccessAtMono !== null &&
      now - this.lastSuccessAtMono < this.options.minIntervalMs
    ) {
      this.options.logger.debug('ado.refresh.skipped', {
        reason,
        why: 'fresh',
      });
      return cacheRefreshResult(this.options.cache());
    }

    this.inFlight = this.run(reason);
    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  private async run(reason: RefreshReason): Promise<RefreshResult> {
    const startedAt = this.options.clock.nowMonoMs();
    this.options.logger.debug('ado.refresh.started', { reason });

    try {
      const result = await this.options.fetchAndCommit(reason);
      this.lastSuccessAtMono = this.options.clock.nowMonoMs();
      this.nextAllowedAtMono = null;
      this.options.connection.mark('connected');
      this.options.connection.setRefreshTimes(result.fetchedAtUtc, null);
      this.options.logger.info('ado.refresh.succeeded', {
        items: result.items.length,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      return result;
    } catch (error) {
      const adoError =
        error instanceof AdoError
          ? error
          : new AdoError('ADO_NETWORK', errorMessage('ADO_NETWORK'), true);

      if (adoError.code === 'ADO_RATE_LIMITED') {
        const retryAfterUtc = adoError.retryAfterUtc ?? null;
        const nowUtc = this.options.clock.nowUtc();
        const retryMs = retryAfterUtc
          ? Math.max(0, Date.parse(retryAfterUtc) - Date.parse(nowUtc))
          : 60_000;
        this.nextAllowedAtMono = this.options.clock.nowMonoMs() + retryMs;
        this.options.connection.setRefreshTimes(
          this.options.connection.view().lastRefreshAtUtc,
          retryAfterUtc,
        );
        this.options.logger.warn('ado.ratelimit', {
          route: '/wit/wiql',
          retryAfterMs: retryMs,
        });
      }

      this.options.logger.warn('ado.refresh.failed', {
        code: adoError.code,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      return this.options.onError(adoError);
    }
  }

  invalidate(): void {
    this.lastSuccessAtMono = null;
    this.nextAllowedAtMono = null;
  }

  async shutdown(timeoutMs = 2000): Promise<void> {
    this.closed = true;
    if (!this.inFlight) {
      return;
    }
    const timeout = new Promise<void>((resolve) => {
      const handle = setTimeout(resolve, timeoutMs);
      handle.unref?.();
    });
    await Promise.race([this.inFlight.catch(() => undefined), timeout]);
  }

  private statusWarning(status: string): AdoWarning {
    if (status === 'expired') {
      return warning('ADO_UNAUTHORIZED', errorMessage('ADO_UNAUTHORIZED'), 'renew-pat', 'error');
    }
    if (status === 'forbidden') {
      return warning('ADO_FORBIDDEN', errorMessage('ADO_FORBIDDEN'), 'open-settings', 'error');
    }
    if (status === 'missing-secret') {
      return warning(
        'ADO_MISSING_SECRET',
        errorMessage('ADO_MISSING_SECRET'),
        'reconnect',
        'error',
      );
    }
    return warning('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), 'reconnect', 'info');
  }
}
