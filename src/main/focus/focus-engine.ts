import { randomUUID } from 'node:crypto';
import type {
  Disposable,
  FocusEngineEvents,
  FocusSnapshot,
  FocusView,
  FocusWarning,
  FocusWarningCode,
  PersistedFocus,
  RestoreInput,
  RestoreResult,
  ScopeChangeResult,
  SelectTaskCommand,
  SelectTaskResult,
  SessionRecord,
  SessionStartedEvent,
  ShutdownResult,
  WorkItemTotal,
} from '@shared/domain/focus';
import { ActiveSessionClock } from './active-session-clock';
import { CommandQueue } from './command-queue';
import { FocusError } from './errors';
import { FocusTotals } from './focus-totals';
import type { CommitOutcome, FocusCommit, FocusEngineDeps, FocusTimings } from './ports';

const DEFAULT_TIMINGS: FocusTimings = {
  tickIntervalMs: 1000,
  checkpointIntervalMs: 30000,
  selectPersistBudgetMs: 200,
  powerPersistBudgetMs: 500,
  shutdownFlushTimeoutMs: 2000,
  recoveryMinSessionMs: 1000,
  tickGapWarnMs: 5000,
};

const MAX_SESSION_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_TOTAL_IDS = 1000;

type CheckpointReason = 'checkpoint' | 'suspend' | 'resume';

type PersistenceStatus = SelectTaskResult['persistence'];

interface CommitAttempt {
  outcome: CommitOutcome;
  timedOut: boolean;
}

export class FocusEngine {
  private focus: PersistedFocus | null = null;
  private clock: ActiveSessionClock | null = null;
  private readonly totals = new FocusTotals();
  private readonly unsent = new Map<string, SessionRecord>();
  private suspended = false;
  private closing = false;
  private closed = false;
  private restored = false;
  private revision = 0;
  private readonly timings: FocusTimings;
  private readonly queue = new CommandQueue();
  private readonly listeners = new Map<keyof FocusEngineEvents, Set<(payload: unknown) => void>>();
  private tickTimer: Disposable | null = null;
  private checkpointTimer: Disposable | null = null;
  private lastTickAtMono: number | null = null;
  private readOnlyWarningEmitted = false;
  private checkpointFailureEmitted = false;
  private shutdownResult: ShutdownResult | null = null;
  private shutdownPromise: Promise<ShutdownResult> | null = null;

  constructor(private readonly deps: FocusEngineDeps) {
    this.timings = { ...DEFAULT_TIMINGS, ...deps.timings };
  }

  on<K extends keyof FocusEngineEvents>(
    event: K,
    listener: (payload: FocusEngineEvents[K]) => void,
  ): Disposable {
    let listeners = this.listeners.get(event);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(event, listeners);
    }

    const wrapped = listener as (payload: unknown) => void;
    listeners.add(wrapped);

    return {
      dispose: () => {
        listeners?.delete(wrapped);
      },
    };
  }

  async restore(input: RestoreInput): Promise<RestoreResult> {
    if (this.restored) {
      throw new FocusError('FOCUS_ALREADY_RESTORED', 'O foco já foi restaurado.');
    }
    if (this.closing || this.closed) {
      throw new FocusError('FOCUS_SHUTTING_DOWN', 'O motor está encerrando.');
    }

    this.restored = true;
    return this.queue.run(() => this.doRestore(input));
  }

  async select(command: SelectTaskCommand): Promise<SelectTaskResult> {
    if (!isValidWorkItemId(command.workItemId)) {
      throw new FocusError('FOCUS_INVALID_WORK_ITEM', 'workItemId inválido.');
    }
    if (this.closed) {
      throw new FocusError('FOCUS_ENGINE_CLOSED', 'O motor já foi encerrado.');
    }
    if (this.closing) {
      throw new FocusError('FOCUS_SHUTTING_DOWN', 'O motor está encerrando.');
    }
    if (!this.restored) {
      throw new FocusError(
        'FOCUS_NOT_RESTORED',
        'O foco precisa ser restaurado antes de selecionar.',
      );
    }

    return this.queue.run(() => this.doSelect(command));
  }

  async suspend(): Promise<void> {
    if (this.closing || this.closed) {
      return;
    }
    return this.queue.run(() => this.doSuspend());
  }

  async resume(): Promise<void> {
    if (this.closing || this.closed) {
      return;
    }
    return this.queue.run(() => this.doResume());
  }

  async checkpoint(reason: CheckpointReason = 'checkpoint'): Promise<void> {
    if (this.closing || this.closed) {
      return;
    }
    return this.queue.run(() => this.doCheckpoint(reason));
  }

  async clearForScopeChange(): Promise<ScopeChangeResult> {
    if (this.closed) {
      throw new FocusError('FOCUS_ENGINE_CLOSED', 'O motor já foi encerrado.');
    }
    if (this.closing) {
      throw new FocusError('FOCUS_SHUTTING_DOWN', 'O motor está encerrando.');
    }
    if (!this.restored) {
      throw new FocusError(
        'FOCUS_NOT_RESTORED',
        'O foco precisa ser restaurado antes da troca de escopo.',
      );
    }

    return this.queue.run(() => this.doClearForScopeChange());
  }

  shutdown(): Promise<ShutdownResult> {
    if (this.shutdownResult) {
      return Promise.resolve(this.shutdownResult);
    }
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.closing = true;
    this.shutdownPromise = this.queue.run(() => this.doShutdown());
    return this.shutdownPromise;
  }

  snapshot(): FocusSnapshot {
    return this.buildSnapshot(this.revision, this.deps.clock.nowUtc());
  }

  totalsFor(workItemIds: readonly number[]): WorkItemTotal[] {
    if (workItemIds.length > MAX_TOTAL_IDS) {
      throw new FocusError('FOCUS_INVALID_ARGUMENT', 'A lista de work items excede 1000 IDs.');
    }

    const seen = new Set<number>();
    for (const workItemId of workItemIds) {
      if (!isValidWorkItemId(workItemId)) {
        throw new FocusError('FOCUS_INVALID_ARGUMENT', 'A lista contém um workItemId inválido.');
      }
      if (seen.has(workItemId)) {
        throw new FocusError('FOCUS_INVALID_ARGUMENT', 'A lista contém workItemIds duplicados.');
      }
      seen.add(workItemId);
    }

    const active =
      this.focus?.activeSession && this.clock
        ? {
            workItemId: this.focus.workItemId,
            elapsedMs: roundDuration(this.clock.elapsed(this.deps.clock.nowMonoMs())),
          }
        : undefined;

    return this.totals.project(workItemIds, active);
  }

  private async doRestore(input: RestoreInput): Promise<RestoreResult> {
    const startedAtMono = this.deps.clock.nowMonoMs();
    this.totals.load(input.sessions);

    for (const warning of input.warnings) {
      this.deps.logger.warn('focus.store.warning', {
        code: warning.code,
        severity: warning.severity,
        file: warning.file,
        detail: warning.detail,
      });
    }

    if (!input.focus) {
      this.focus = null;
      this.clock = null;
      this.suspended = false;
      this.stopTimers();
      this.publishSnapshot();

      const result: RestoreResult = {
        restoredWorkItemId: null,
        startedSessionId: null,
        recoveredCrash: false,
        synthesizedSessionId: null,
        discardedMs: 0,
      };
      this.deps.logger.info('focus.restore.completed', {
        restoredWorkItemId: null,
        recoveredCrash: false,
        synthesizedSessionId: null,
        discardedMs: 0,
        storeMode: input.storeMode,
        durationMs: this.deps.clock.nowMonoMs() - startedAtMono,
      });
      return result;
    }

    const focus: PersistedFocus = {
      ...input.focus,
      activeSession: input.focus.activeSession ? { ...input.focus.activeSession } : null,
      checkpoint: input.focus.checkpoint ? { ...input.focus.checkpoint } : null,
    };

    let recoveredCrash = false;
    let synthesizedSessionId: string | null = null;
    let discardedMs = 0;
    const syntheticSessions: SessionRecord[] = [];

    if (focus.activeSession) {
      recoveredCrash = true;
      const active = focus.activeSession;
      const alreadyCommitted = input.sessions.some((session) => session.id === active.id);

      if (!alreadyCommitted) {
        const checkpoint = focus.checkpoint;
        const coherent =
          checkpoint !== null &&
          checkpoint.sessionId === active.id &&
          checkpoint.workItemId === active.workItemId &&
          Number.isSafeInteger(checkpoint.elapsedMs) &&
          checkpoint.elapsedMs >= 0 &&
          checkpoint.elapsedMs <= MAX_SESSION_MS;

        if (coherent && checkpoint.elapsedMs >= this.timings.recoveryMinSessionMs) {
          const record: SessionRecord = {
            id: active.id,
            workItemId: active.workItemId,
            startedAtUtc: active.startedAtUtc,
            endedAtUtc: checkpoint.atUtc,
            durationMs: checkpoint.elapsedMs,
            endReason: 'crash-recovery',
          };

          syntheticSessions.push(record);
          this.totals.add(record);
          this.unsent.set(record.id, record);
          synthesizedSessionId = record.id;

          if (active.workItemId !== focus.workItemId) {
            this.logRecoveryRepair('workItemMismatch', active.workItemId, 0);
          }
        } else if (coherent) {
          discardedMs = checkpoint.elapsedMs;
          this.deps.logger.info('focus.session.discarded', {
            sessionId: active.id,
            workItemId: active.workItemId,
            elapsedMs: checkpoint.elapsedMs,
          });
          this.emitWarning(
            'FOCUS_SESSION_DISCARDED',
            'warn',
            'Sessão de recuperação com menos de 1 s foi descartada.',
          );
        } else {
          discardedMs = checkpoint?.elapsedMs ?? 0;
          this.logRecoveryRepair('checkpointInvalid', active.workItemId, discardedMs);
        }
      }

      focus.activeSession = null;
      focus.checkpoint = null;
    } else if (focus.checkpoint) {
      focus.checkpoint = null;
      this.logRecoveryRepair('checkpointWithoutSession', focus.workItemId, 0);
    }

    this.focus = focus;

    const nowMono = this.deps.clock.nowMonoMs();
    const nowUtc = this.deps.clock.nowUtc();
    const sessionId = randomUUID();

    this.focus = {
      ...focus,
      activeSession: {
        id: sessionId,
        workItemId: focus.workItemId,
        startedAtUtc: nowUtc,
      },
      checkpoint: {
        sessionId,
        workItemId: focus.workItemId,
        atUtc: nowUtc,
        elapsedMs: 0,
        suspended: false,
      },
    };
    this.clock = new ActiveSessionClock((anomaly) => this.logClockAnomaly(anomaly.monoDeltaMs));
    this.clock.start(nowMono);
    this.suspended = false;
    this.startTimers();
    this.publishSnapshot();

    const startedEvent: SessionStartedEvent = {
      sessionId,
      workItemId: focus.workItemId,
      startedAtUtc: nowUtc,
      cause: 'restore',
    };
    this.emit('sessionStarted', startedEvent);
    this.deps.logger.info('focus.session.started', {
      sessionId,
      workItemId: focus.workItemId,
      cause: 'restore',
    });

    const appendSessions = [...this.unsent.values()];
    const attempt = await this.commitWithBudget(
      this.focus,
      appendSessions,
      'recovery',
      this.timings.powerPersistBudgetMs,
    );
    if (attempt.outcome.persisted) {
      this.clearUnsent(appendSessions);
    }
    this.handleCommitAttempt(attempt, 'recovery');

    const result: RestoreResult = {
      restoredWorkItemId: focus.workItemId,
      startedSessionId: sessionId,
      recoveredCrash,
      synthesizedSessionId,
      discardedMs,
    };
    this.deps.logger.info('focus.restore.completed', {
      restoredWorkItemId: focus.workItemId,
      recoveredCrash,
      synthesizedSessionId,
      discardedMs,
      storeMode: input.storeMode,
      durationMs: this.deps.clock.nowMonoMs() - startedAtMono,
    });

    return result;
  }

  private async doSelect(command: SelectTaskCommand): Promise<SelectTaskResult> {
    const startedAtMono = this.deps.clock.nowMonoMs();

    if (this.focus?.workItemId === command.workItemId) {
      this.deps.logger.debug('focus.select.noop', {
        workItemId: command.workItemId,
        commandId: command.commandId,
      });
      return {
        changed: false,
        snapshot: this.snapshot(),
        persistence: this.noopPersistence(),
      };
    }

    const nowMono = this.deps.clock.nowMonoMs();
    const nowUtc = this.deps.clock.nowUtc();
    let endedSessionId: string | undefined;

    if (this.focus?.activeSession && this.clock) {
      const active = this.focus.activeSession;
      const durationMs = roundDuration(this.clock.elapsed(nowMono));
      const record: SessionRecord = {
        id: active.id,
        workItemId: active.workItemId,
        startedAtUtc: active.startedAtUtc,
        endedAtUtc: nowUtc,
        durationMs,
        endReason: 'switch',
      };

      this.totals.add(record);
      this.unsent.set(record.id, record);
      endedSessionId = record.id;

      this.deps.logger.info('focus.session.ended', {
        sessionId: record.id,
        workItemId: record.workItemId,
        durationMs,
        endReason: 'switch',
        commandId: command.commandId,
      });
    }

    const sessionId = randomUUID();
    this.focus = {
      workItemId: command.workItemId,
      pinnedAtUtc: nowUtc,
      activeSession: {
        id: sessionId,
        workItemId: command.workItemId,
        startedAtUtc: nowUtc,
      },
      checkpoint: {
        sessionId,
        workItemId: command.workItemId,
        atUtc: nowUtc,
        elapsedMs: 0,
        suspended: false,
      },
    };
    this.clock = new ActiveSessionClock((anomaly) => this.logClockAnomaly(anomaly.monoDeltaMs));
    this.clock.start(nowMono);
    this.suspended = false;
    this.startTimers();

    const snapshot = this.publishSnapshot();
    const startedEvent: SessionStartedEvent = {
      sessionId,
      workItemId: command.workItemId,
      startedAtUtc: nowUtc,
      cause: 'select',
      commandId: command.commandId,
    };
    this.emit('sessionStarted', startedEvent);
    this.deps.logger.info('focus.session.started', {
      sessionId,
      workItemId: command.workItemId,
      cause: 'select',
      commandId: command.commandId,
    });

    const appendSessions = [...this.unsent.values()];
    const attempt = await this.commitWithBudget(
      this.focus,
      appendSessions,
      'select',
      this.timings.selectPersistBudgetMs,
      command.commandId,
    );
    if (attempt.outcome.persisted) {
      this.clearUnsent(appendSessions);
    }
    this.handleCommitAttempt(attempt, 'select', command.commandId);

    const durationMs = this.deps.clock.nowMonoMs() - startedAtMono;
    if (durationMs > this.timings.selectPersistBudgetMs) {
      this.deps.logger.warn('focus.select.slow', {
        commandId: command.commandId,
        durationMs,
      });
    }

    return {
      changed: true,
      snapshot,
      endedSessionId,
      persistence: this.persistenceFor(attempt),
      warning: attempt.outcome.warning,
    };
  }

  private async doSuspend(): Promise<void> {
    if (!this.focus?.activeSession || !this.clock) {
      this.deps.logger.debug('focus.suspend.noop');
      return;
    }
    if (this.suspended) {
      this.deps.logger.debug('focus.suspend.noop');
      return;
    }

    const nowMono = this.deps.clock.nowMonoMs();
    const nowUtc = this.deps.clock.nowUtc();
    const elapsedMs = roundDuration(this.clock.suspend(nowMono));
    this.suspended = true;
    this.updateCheckpoint(elapsedMs, true, nowUtc);
    this.stopTimers();
    this.publishSnapshot();

    const appendSessions = [...this.unsent.values()];
    const attempt = await this.commitWithBudget(
      this.focus,
      appendSessions,
      'suspend',
      this.timings.powerPersistBudgetMs,
    );
    if (attempt.outcome.persisted) {
      this.clearUnsent(appendSessions);
    }
    this.handleCommitAttempt(attempt, 'suspend');

    this.deps.logger.info('focus.suspend', {
      sessionId: this.focus.activeSession?.id,
      elapsedMs,
    });
  }

  private async doResume(): Promise<void> {
    if (!this.focus?.activeSession || !this.clock) {
      this.deps.logger.debug('focus.resume.noop');
      return;
    }
    if (!this.suspended) {
      this.logClockAnomaly(0);
      this.emitWarning(
        'FOCUS_CLOCK_ANOMALY',
        'warn',
        'Retomada recebida sem suspensão registrada.',
      );
      return;
    }

    const nowMono = this.deps.clock.nowMonoMs();
    const nowUtc = this.deps.clock.nowUtc();
    this.clock.resume(nowMono);
    this.suspended = false;
    const elapsedMs = roundDuration(this.clock.elapsed(nowMono));
    this.updateCheckpoint(elapsedMs, false, nowUtc);
    this.startTimers();
    this.publishSnapshot();

    const appendSessions = [...this.unsent.values()];
    const attempt = await this.commitWithBudget(
      this.focus,
      appendSessions,
      'resume',
      this.timings.powerPersistBudgetMs,
    );
    if (attempt.outcome.persisted) {
      this.clearUnsent(appendSessions);
    }
    this.handleCommitAttempt(attempt, 'resume');

    this.deps.logger.info('focus.resume', {
      sessionId: this.focus.activeSession?.id,
      elapsedMs,
    });
  }

  private async doCheckpoint(reason: CheckpointReason): Promise<void> {
    if (!this.focus?.activeSession || !this.clock) {
      return;
    }

    const nowMono = this.deps.clock.nowMonoMs();
    const nowUtc = this.deps.clock.nowUtc();
    const elapsedMs = roundDuration(this.clock.elapsed(nowMono));
    this.updateCheckpoint(elapsedMs, this.suspended, nowUtc);

    const appendSessions = [...this.unsent.values()];
    const attempt = await this.commitWithBudget(
      this.focus,
      appendSessions,
      reason,
      this.timings.powerPersistBudgetMs,
    );
    if (attempt.outcome.persisted) {
      this.clearUnsent(appendSessions);
    }
    this.handleCommitAttempt(attempt, reason);

    if (attempt.outcome.persisted) {
      this.deps.logger.debug('focus.checkpoint.written', {
        sessionId: this.focus.activeSession?.id,
        elapsedMs,
        reason,
      });
    } else {
      this.deps.logger.warn('focus.checkpoint.failed', {
        sessionId: this.focus.activeSession?.id,
        code: attempt.timedOut
          ? 'FOCUS_COMMIT_PENDING'
          : (attempt.outcome.warning?.code ?? 'STORE_WRITE_FAILED'),
        reason,
      });
    }
  }

  private async doShutdown(): Promise<ShutdownResult> {
    let endedSessionId: string | null = null;
    let durationMs = 0;
    let persisted = true;

    if (this.focus?.activeSession && this.clock) {
      const active = this.focus.activeSession;
      const nowMono = this.deps.clock.nowMonoMs();
      const nowUtc = this.deps.clock.nowUtc();
      durationMs = roundDuration(this.clock.elapsed(nowMono));

      const record: SessionRecord = {
        id: active.id,
        workItemId: active.workItemId,
        startedAtUtc: active.startedAtUtc,
        endedAtUtc: nowUtc,
        durationMs,
        endReason: 'app-exit',
      };

      this.totals.add(record);
      this.unsent.set(record.id, record);
      endedSessionId = record.id;

      this.stopTimers();
      this.focus = { ...this.focus, activeSession: null, checkpoint: null };
      this.clock = null;
      this.suspended = false;

      const appendSessions = [...this.unsent.values()];
      const attempt = await this.commitWithBudget(
        this.focus,
        appendSessions,
        'shutdown',
        this.timings.shutdownFlushTimeoutMs,
      );
      persisted = attempt.outcome.persisted;
      if (persisted) {
        this.clearUnsent(appendSessions);
      }
      this.handleCommitAttempt(attempt, 'shutdown');

      this.deps.logger.info('focus.session.ended', {
        sessionId: record.id,
        workItemId: record.workItemId,
        durationMs,
        endReason: 'app-exit',
      });
    } else {
      this.stopTimers();
      this.focus = this.focus ? { ...this.focus, activeSession: null, checkpoint: null } : null;
      this.clock = null;
      this.suspended = false;
    }

    this.closed = true;
    const result: ShutdownResult = { endedSessionId, durationMs, persisted };
    this.shutdownResult = result;
    this.deps.logger.info('focus.shutdown.completed', {
      endedSessionId,
      durationMs,
      persisted,
    });
    return result;
  }

  private async doClearForScopeChange(): Promise<ScopeChangeResult> {
    if (!this.focus) {
      return { cleared: true, persisted: true };
    }

    const previousFocus = this.focus;
    const previousClock = this.clock;
    const previousSuspended = this.suspended;
    const nowMono = this.deps.clock.nowMonoMs();
    const nowUtc = this.deps.clock.nowUtc();

    let record: SessionRecord | null = null;
    if (previousFocus.activeSession && previousClock) {
      const active = previousFocus.activeSession;
      record = {
        id: active.id,
        workItemId: active.workItemId,
        startedAtUtc: active.startedAtUtc,
        endedAtUtc: nowUtc,
        durationMs: roundDuration(previousClock.elapsed(nowMono)),
        endReason: 'scope-change',
      };
      this.unsent.set(record.id, record);
    }

    this.stopTimers();
    this.focus = null;
    this.clock = null;
    this.suspended = false;

    let outcome: CommitOutcome;
    try {
      outcome = await this.deps.store.commitFocus({
        focus: null,
        appendSessions: record ? [record] : [],
        reason: 'scope-change',
      });
    } catch (error) {
      outcome = {
        persisted: false,
        stateWritten: false,
        mode: this.deps.store.status().mode,
        warning: {
          code: 'STORE_WRITE_FAILED',
          severity: 'error',
          atUtc: this.deps.clock.nowUtc(),
          detail: errorMessage(error),
        },
      };
    }

    if (outcome.stateWritten) {
      if (record) {
        this.totals.add(record);
        if (outcome.persisted) {
          this.unsent.delete(record.id);
        }
      }

      this.publishSnapshot();
      this.handleCommitAttempt({ outcome, timedOut: false }, 'scope-change');
      this.deps.logger.info('focus.scope_change.cleared', {
        endedSessionId: record?.id ?? null,
        durationMs: record?.durationMs ?? 0,
        persisted: outcome.persisted,
      });
      return {
        cleared: true,
        persisted: outcome.persisted,
        warning: outcome.warning,
      };
    }

    if (record) {
      this.unsent.delete(record.id);
    }
    this.focus = previousFocus;
    this.clock = previousClock;
    this.suspended = previousSuspended;
    if (this.focus?.activeSession && this.clock && !this.suspended) {
      this.startTimers();
    }
    this.publishSnapshot();
    this.handleCommitAttempt({ outcome, timedOut: false }, 'scope-change');
    this.deps.logger.warn('focus.scope_change.reverted', {
      workItemId: previousFocus.workItemId,
      code: outcome.warning?.code ?? 'STORE_WRITE_FAILED',
    });
    return { cleared: false, persisted: false, warning: outcome.warning };
  }

  private buildSnapshot(revision: number, updatedAtUtc: string): FocusSnapshot {
    return {
      revision,
      focus: this.buildFocusView(),
      updatedAtUtc,
    };
  }

  private buildFocusView(): FocusView | null {
    const focus = this.focus;
    const clock = this.clock;
    if (!focus?.activeSession || !clock) {
      return null;
    }

    const elapsedMs = roundDuration(clock.elapsed(this.deps.clock.nowMonoMs()));
    return {
      workItemId: focus.workItemId,
      sessionId: focus.activeSession.id,
      startedAtUtc: focus.activeSession.startedAtUtc,
      elapsedMs,
      totalMs: this.totals.totalFor(focus.workItemId, elapsedMs),
      suspended: this.suspended,
    };
  }

  private publishSnapshot(): FocusSnapshot {
    this.revision += 1;
    const snapshot = this.buildSnapshot(this.revision, this.deps.clock.nowUtc());
    this.emit('snapshot', snapshot);
    return snapshot;
  }

  private updateCheckpoint(elapsedMs: number, suspended: boolean, atUtc: string): void {
    const focus = this.focus;
    if (!focus?.activeSession) {
      return;
    }

    this.focus = {
      ...focus,
      checkpoint: {
        sessionId: focus.activeSession.id,
        workItemId: focus.activeSession.workItemId,
        atUtc,
        elapsedMs,
        suspended,
      },
    };
  }

  private async commitWithBudget(
    focus: PersistedFocus | null,
    appendSessions: readonly SessionRecord[],
    reason: FocusCommit['reason'],
    budgetMs: number,
    commandId?: string,
  ): Promise<CommitAttempt> {
    const commitAttempt = Promise.resolve()
      .then(() =>
        this.deps.store.commitFocus({
          focus,
          appendSessions,
          reason,
          commandId,
        }),
      )
      .then(
        (outcome): CommitAttempt => ({ outcome, timedOut: false }),
        (error: unknown): CommitAttempt => ({
          outcome: {
            persisted: false,
            stateWritten: false,
            mode: this.deps.store.status().mode,
            warning: {
              code: 'STORE_WRITE_FAILED',
              severity: 'error',
              atUtc: this.deps.clock.nowUtc(),
              detail: errorMessage(error),
            },
          },
          timedOut: false,
        }),
      );

    let timer: Disposable | undefined;
    const timeoutAttempt = new Promise<CommitAttempt>((resolve) => {
      timer = this.deps.timers.after(Math.max(0, budgetMs), () => {
        resolve({
          outcome: {
            persisted: false,
            stateWritten: false,
            mode: this.deps.store.status().mode,
          },
          timedOut: true,
        });
      });
    });

    try {
      return await Promise.race([commitAttempt, timeoutAttempt]);
    } finally {
      timer?.dispose();
    }
  }

  private handleCommitAttempt(
    attempt: CommitAttempt,
    reason: FocusCommit['reason'],
    commandId?: string,
  ): void {
    if (attempt.timedOut) {
      if (reason !== 'select') {
        this.deps.logger.warn('focus.checkpoint.failed', {
          code: 'FOCUS_COMMIT_PENDING',
          reason,
          commandId,
        });
      }
      return;
    }

    const outcome = attempt.outcome;
    if (outcome.persisted) {
      this.readOnlyWarningEmitted = false;
      this.checkpointFailureEmitted = false;
      return;
    }

    if (outcome.mode === 'read-only') {
      if (!this.readOnlyWarningEmitted) {
        this.readOnlyWarningEmitted = true;
        this.emitWarning(
          'FOCUS_STORE_READ_ONLY',
          'warn',
          'O tempo continua contando, mas não está sendo gravado.',
          commandId,
        );
      }
      return;
    }

    if (!this.checkpointFailureEmitted) {
      this.checkpointFailureEmitted = true;
      this.emitWarning(
        'FOCUS_CHECKPOINT_FAILED',
        'warn',
        'Não foi possível gravar o checkpoint; o tempo continua em memória.',
        commandId,
      );
    }
  }

  private persistenceFor(attempt: CommitAttempt): PersistenceStatus {
    if (attempt.outcome.mode === 'read-only') {
      return 'read-only';
    }
    if (attempt.outcome.persisted) {
      return 'persisted';
    }
    return 'pending';
  }

  private noopPersistence(): PersistenceStatus {
    return this.deps.store.status().mode === 'read-only' ? 'read-only' : 'persisted';
  }

  private clearUnsent(sessions: readonly SessionRecord[]): void {
    for (const session of sessions) {
      this.unsent.delete(session.id);
    }
  }

  private startTimers(): void {
    if (this.tickTimer || this.checkpointTimer) {
      return;
    }
    if (
      !this.focus?.activeSession ||
      !this.clock ||
      this.suspended ||
      this.closing ||
      this.closed
    ) {
      return;
    }

    this.lastTickAtMono = null;
    this.tickTimer = this.deps.timers.every(this.timings.tickIntervalMs, () => {
      try {
        this.handleTick();
      } catch (error) {
        this.deps.logger.error('focus.tick.failed', { error: errorMessage(error) });
      }
    });
    this.checkpointTimer = this.deps.timers.every(this.timings.checkpointIntervalMs, () => {
      void this.checkpoint('checkpoint').catch((error: unknown) => {
        this.deps.logger.error('focus.checkpoint.failed', {
          code: 'FOCUS_CHECKPOINT_FAILED',
          reason: 'checkpoint',
          detail: errorMessage(error),
        });
      });
    });
  }

  private stopTimers(): void {
    this.tickTimer?.dispose();
    this.checkpointTimer?.dispose();
    this.tickTimer = null;
    this.checkpointTimer = null;
    this.lastTickAtMono = null;
  }

  private handleTick(): void {
    if (
      !this.focus?.activeSession ||
      !this.clock ||
      this.suspended ||
      this.closing ||
      this.closed
    ) {
      return;
    }

    const nowMono = this.deps.clock.nowMonoMs();
    if (
      this.lastTickAtMono !== null &&
      nowMono - this.lastTickAtMono > this.timings.tickGapWarnMs
    ) {
      this.logClockAnomaly(nowMono - this.lastTickAtMono);
    }
    this.lastTickAtMono = nowMono;

    const elapsedMs = roundDuration(this.clock.elapsed(nowMono));
    this.emit('tick', {
      sessionId: this.focus.activeSession.id,
      workItemId: this.focus.workItemId,
      elapsedMs,
      totalMs: this.totals.totalFor(this.focus.workItemId, elapsedMs),
      atUtc: this.deps.clock.nowUtc(),
    });
  }

  private logClockAnomaly(monoDeltaMs: number): void {
    this.deps.logger.warn('focus.clock.anomaly', {
      monoDeltaMs,
      wallDeltaMs: 0,
    });
  }

  private logRecoveryRepair(rule: string, workItemId: number, discardedMs: number): void {
    this.deps.logger.warn('focus.recovery.repaired', {
      rule,
      workItemId,
      discardedMs,
    });
    this.emitWarning('FOCUS_RECOVERY_REPAIRED', 'warn', `Recuperação reparada: ${rule}.`);
  }

  private emitWarning(
    code: FocusWarningCode,
    severity: FocusWarning['severity'],
    message: string,
    commandId?: string,
  ): void {
    const warning: FocusWarning = {
      code,
      severity,
      message,
      atUtc: this.deps.clock.nowUtc(),
      commandId,
    };
    this.emit('warning', warning);
  }

  private emit<K extends keyof FocusEngineEvents>(event: K, payload: FocusEngineEvents[K]): void {
    const listeners = this.listeners.get(event);
    if (!listeners) {
      return;
    }

    for (const listener of [...listeners]) {
      try {
        (listener as (value: FocusEngineEvents[K]) => void)(payload);
      } catch (error) {
        this.deps.logger.error('focus.listener.failed', {
          event,
          error: errorMessage(error),
        });
      }
    }
  }
}

function isValidWorkItemId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function roundDuration(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.min(MAX_SESSION_MS, Math.round(value));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
