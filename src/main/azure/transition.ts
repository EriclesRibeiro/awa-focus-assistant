import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { InteractionReason, TransitionResult } from '@shared/domain/ado';
import type { SessionStartedEvent } from '@shared/domain/focus';
import type { PendingTransition } from '@shared/domain/store';
import type { ConnectionManager } from './connection';
import { AdoError, errorMessage } from './errors';
import type { CachePort, ConfigPort, FocusPort, PendingPort } from './ports';
import { inProgressState, resolveCategory, type StateCategoryResolver } from './states';
import { toSummary, type WorkItemService } from './work-items';

const FRESH_SUMMARY_MS = 30_000;

export type TransitionReason = 'focus' | 'focus-change' | 'retry' | 'interaction';

interface TransitionJob {
  workItemId: number;
  reason: TransitionReason;
  once: boolean;
}

export interface TransitionServiceOptions {
  connection: ConnectionManager;
  workItems: WorkItemService;
  states: StateCategoryResolver;
  pending: PendingPort;
  cache: CachePort;
  focus: FocusPort;
  config: ConfigPort;
  logger: Logger;
  clock: Clock;
  queueMax: number;
  onChange?: () => void;
}

export class TransitionService {
  private queue: TransitionJob[] = [];
  private readonly inFlightIds = new Set<number>();
  private draining: Promise<void> | null = null;
  private pending: PendingTransition | null;
  private retryAfterMono: number | null = null;
  private closed = false;

  constructor(private readonly options: TransitionServiceOptions) {
    this.pending = options.pending.read();
  }

  onFocusStarted(event: SessionStartedEvent): void {
    if (event.cause === 'restore') {
      this.options.logger.debug('ado.transition.skipped', {
        workItemId: event.workItemId,
        why: 'restore',
      });
      return;
    }

    if (!this.options.config.automationEnabled()) {
      if (this.pending) {
        void this.clearPending();
      }
      this.options.logger.debug('ado.transition.skipped', {
        workItemId: event.workItemId,
        why: 'automation-off',
      });
      return;
    }

    const previous = this.pending;
    if (previous && previous.workItemId !== event.workItemId) {
      if (this.enqueue({ workItemId: previous.workItemId, reason: 'focus-change', once: true })) {
        void this.clearPending();
      }
    }

    this.enqueue({ workItemId: event.workItemId, reason: 'focus', once: false });
  }

  async onUserInteraction(reason: InteractionReason): Promise<void> {
    if (this.closed) {
      return;
    }

    if (this.pending) {
      if (this.pending.workItemId !== this.options.focus.currentWorkItemId()) {
        this.options.logger.warn('ado.transition.discarded', {
          workItemId: this.pending.workItemId,
          code: 'ADO_TRANSITION_DISCARDED',
        });
        await this.clearPending();
        return;
      }

      if (this.retryAfterMono !== null && this.options.clock.nowMonoMs() < this.retryAfterMono) {
        this.options.logger.debug('ado.refresh.skipped', {
          reason,
          why: 'transition-rate-limited',
        });
        return;
      }

      this.enqueue({
        workItemId: this.pending.workItemId,
        reason: 'retry',
        once: false,
      });
      return;
    }

    const workItemId = this.options.focus.currentWorkItemId();
    if (workItemId !== null && this.options.config.automationEnabled()) {
      this.enqueue({ workItemId, reason: 'interaction', once: false });
    }
  }

  reloadPending(): void {
    this.pending = this.options.pending.read();
  }

  async shutdown(): Promise<void> {
    this.closed = true;
    this.queue = [];
    if (!this.draining) {
      return;
    }
    const timeout = new Promise<void>((resolve) => {
      const handle = setTimeout(resolve, 2000);
      handle.unref?.();
    });
    await Promise.race([this.draining, timeout]);
  }

  private enqueue(job: TransitionJob): boolean {
    if (this.closed) {
      return false;
    }
    if (this.inFlightIds.has(job.workItemId)) {
      this.options.logger.debug('ado.transition.skipped', {
        workItemId: job.workItemId,
        why: 'duplicate',
      });
      return false;
    }
    if (this.queue.length >= this.options.queueMax) {
      this.options.logger.warn('ado.transition.skipped', {
        workItemId: job.workItemId,
        why: 'queue-full',
      });
      return false;
    }

    this.queue.push(job);
    this.inFlightIds.add(job.workItemId);
    if (!this.draining) {
      this.draining = this.drain().finally(() => {
        this.draining = null;
      });
    }
    return true;
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) {
        break;
      }
      try {
        await this.apply(job);
      } catch {
        this.options.logger.error('ado.transition.unexpected', {
          workItemId: job.workItemId,
        });
      } finally {
        this.inFlightIds.delete(job.workItemId);
        this.options.onChange?.();
      }
    }
  }

  private async apply(job: TransitionJob): Promise<TransitionResult> {
    if (this.closed || !this.options.config.automationEnabled()) {
      this.options.logger.debug('ado.transition.skipped', {
        workItemId: job.workItemId,
        why: 'automation-off',
      });
      return { status: 'skipped', workItemId: job.workItemId };
    }

    const connectionScope = this.options.connection.currentScope();
    if (!connectionScope) {
      const error = new AdoError('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
      this.options.logger.warn('ado.transition.failed', {
        workItemId: job.workItemId,
        code: error.code,
      });
      return this.failure(job.workItemId, error);
    }

    let summary = this.options.workItems.get(job.workItemId);
    const nowUtc = this.options.clock.nowUtc();

    if (!summary || this.options.workItems.ageMs(nowUtc) > FRESH_SUMMARY_MS) {
      try {
        const batch = await this.options.workItems.fetchByIds([job.workItemId]);
        const raw = batch.items[0];
        if (!raw) {
          const error = new AdoError('ADO_NOT_FOUND', errorMessage('ADO_NOT_FOUND'), false);
          this.options.logger.warn('ado.transition.failed', {
            workItemId: job.workItemId,
            code: error.code,
          });
          return this.failure(job.workItemId, error);
        }
        const states = await this.options.states.load(raw.workItemType);
        summary = toSummary(
          raw,
          resolveCategory(states.states, raw.state),
          this.options.connection.requireUrls(),
        );
        this.options.workItems.put(summary);
      } catch (error) {
        return this.handleApplyError(job, error);
      }
    }

    let loaded;
    try {
      loaded = await this.options.states.load(summary.workItemType);
    } catch (error) {
      return this.handleApplyError(job, error);
    }

    const category = resolveCategory(loaded.states, summary.state);
    if (category !== 'Proposed') {
      this.options.logger.debug('ado.transition.skipped', {
        workItemId: job.workItemId,
        why: `category-${category}`,
      });
      if (this.pending?.workItemId === job.workItemId) {
        await this.clearPending();
      }
      return { status: 'skipped', workItemId: job.workItemId };
    }

    const target = inProgressState(loaded.states);
    if (!target) {
      const error = new AdoError(
        'ADO_NO_INPROGRESS_STATE',
        errorMessage('ADO_NO_INPROGRESS_STATE'),
        false,
      );
      this.options.logger.warn('ado.transition.failed', {
        workItemId: job.workItemId,
        code: error.code,
      });
      if (this.pending?.workItemId === job.workItemId) {
        await this.clearPending();
      }
      return this.failure(job.workItemId, error);
    }

    const startedAt = this.options.clock.nowMonoMs();
    this.options.logger.debug('ado.transition.started', {
      workItemId: job.workItemId,
      from: summary.state,
      to: target,
      reason: job.reason,
    });

    try {
      const response = await this.options.connection.request<unknown>({
        method: 'PATCH',
        endpoint: this.options.connection.requireUrls().patch(job.workItemId),
        body: JSON.stringify([{ op: 'replace', path: '/fields/System.State', value: target }]),
        contentType: 'application/json-patch+json',
      });
      this.options.connection.ensureOk(response);
    } catch (error) {
      return this.handleApplyError(job, error, summary.state, target, startedAt);
    }

    if (this.options.connection.currentScope()?.scopeKey !== connectionScope.scopeKey) {
      this.options.logger.debug('ado.transition.skipped', {
        workItemId: job.workItemId,
        why: 'scope-changed',
      });
      return { status: 'skipped', workItemId: job.workItemId };
    }

    this.options.workItems.updateAfterTransition(job.workItemId, target, 'InProgress');
    await this.saveCache();
    if (this.pending?.workItemId === job.workItemId) {
      await this.clearPending();
    }

    this.options.logger.info('ado.transition.applied', {
      workItemId: job.workItemId,
      to: target,
      durationMs: this.options.clock.nowMonoMs() - startedAt,
    });

    return {
      status: 'applied',
      workItemId: job.workItemId,
      targetState: target,
    };
  }

  private async handleApplyError(
    job: TransitionJob,
    error: unknown,
    fromState: string | null = null,
    targetState: string | null = null,
    startedAt: number | null = null,
  ): Promise<TransitionResult> {
    const adoError =
      error instanceof AdoError
        ? error
        : new AdoError('ADO_NETWORK', errorMessage('ADO_NETWORK'), true);

    this.handleAuth(adoError);
    if (adoError.code === 'ADO_RATE_LIMITED') {
      if (adoError.retryAfterUtc) {
        const retryMs = Math.max(
          0,
          Date.parse(adoError.retryAfterUtc) - Date.parse(this.options.clock.nowUtc()),
        );
        this.retryAfterMono = this.options.clock.nowMonoMs() + retryMs;
        this.options.logger.warn('ado.ratelimit', {
          route: '/wit/workitems/:id',
          retryAfterMs: retryMs,
        });
      }
    }

    const stillFocused = this.options.focus.currentWorkItemId() === job.workItemId;

    if (adoError.retryable && stillFocused && !job.once && fromState && targetState) {
      const previous = this.pending?.workItemId === job.workItemId ? this.pending : null;
      const now = this.options.clock.nowUtc();
      const pending: PendingTransition = {
        workItemId: job.workItemId,
        fromState,
        toState: targetState,
        lastErrorCode: adoError.code,
        attempts: (previous?.attempts ?? 0) + 1,
        createdAtUtc: previous?.createdAtUtc ?? now,
        updatedAtUtc: now,
      };
      this.pending = pending;
      try {
        const outcome = await this.options.pending.save(pending);
        if (!outcome.persisted) {
          this.options.logger.warn('ado.transition.pending_save_failed', {
            workItemId: job.workItemId,
            code: outcome.warning?.code ?? 'STORE_WRITE_FAILED',
          });
        }
      } catch {
        this.options.logger.warn('ado.transition.pending_save_failed', {
          workItemId: job.workItemId,
          code: 'STORE_WRITE_FAILED',
        });
      }

      this.options.logger.warn('ado.transition.pending', {
        workItemId: job.workItemId,
        code: adoError.code,
        attempts: pending.attempts,
      });
      return {
        status: 'pending',
        workItemId: job.workItemId,
        targetState,
        error: {
          code: adoError.code,
          message: adoError.message,
          retryable: true,
          status: adoError.status,
        },
      };
    }

    if (this.pending?.workItemId === job.workItemId) {
      await this.clearPending();
    }

    if (adoError.retryable) {
      this.options.logger.warn('ado.transition.discarded', {
        workItemId: job.workItemId,
        code: adoError.code,
      });
    } else {
      this.options.logger.warn('ado.transition.failed', {
        workItemId: job.workItemId,
        code: adoError.code,
        ...(startedAt === null ? {} : { durationMs: this.options.clock.nowMonoMs() - startedAt }),
      });
    }

    return this.failure(job.workItemId, adoError);
  }

  private failure(workItemId: number, error: AdoError): TransitionResult {
    return {
      status: 'failed',
      workItemId,
      error: {
        code: error.code,
        message: error.message,
        retryable: error.retryable,
        status: error.status,
      },
    };
  }

  private handleAuth(error: AdoError): void {
    const scopeKey = this.options.connection.currentScope()?.scopeKey;
    if (error.code === 'ADO_UNAUTHORIZED') {
      this.options.connection.mark('expired', error.code);
      this.options.logger.warn('ado.auth.expired', { scopeKey });
    } else if (error.code === 'ADO_FORBIDDEN') {
      this.options.connection.mark('forbidden', error.code);
      this.options.logger.warn('ado.auth.forbidden', { scopeKey });
    }
  }

  private async saveCache(): Promise<void> {
    try {
      const outcome = await this.options.cache.save({
        fetchedAtUtc: this.options.workItems.fetchedAt(),
        items: this.options.workItems.items(),
      });
      if (!outcome.persisted) {
        this.options.logger.warn('ado.cache.save_failed', {
          code: outcome.warning?.code ?? 'STORE_WRITE_FAILED',
        });
      }
    } catch {
      this.options.logger.warn('ado.cache.save_failed', {
        code: 'STORE_WRITE_FAILED',
      });
    }
  }

  private async clearPending(): Promise<void> {
    if (!this.pending) {
      return;
    }
    const previous = this.pending;
    this.pending = null;
    try {
      const outcome = await this.options.pending.save(null);
      if (!outcome.persisted) {
        this.pending = previous;
        this.options.logger.warn('ado.transition.pending_save_failed', {
          workItemId: previous.workItemId,
          code: outcome.warning?.code ?? 'STORE_WRITE_FAILED',
        });
      }
    } catch {
      this.pending = previous;
      this.options.logger.warn('ado.transition.pending_save_failed', {
        workItemId: previous.workItemId,
        code: 'STORE_WRITE_FAILED',
      });
    }
    this.options.onChange?.();
  }
}
