import type { LogFields, Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { Disposable } from '@shared/domain/focus';
import type { CommitOutcome, FocusCommit, StoreStatus } from '@shared/domain/store';

export type { Clock, CommitOutcome, FocusCommit, LogFields, Logger, StoreStatus };

export interface TimerPort {
  every(intervalMs: number, callback: () => void): Disposable;
  after(delayMs: number, callback: () => void): Disposable;
}

export interface FocusStorePort {
  commitFocus(change: FocusCommit): Promise<CommitOutcome>;
  status(): StoreStatus;
}

export interface FocusTimings {
  tickIntervalMs: number;
  checkpointIntervalMs: number;
  selectPersistBudgetMs: number;
  powerPersistBudgetMs: number;
  shutdownFlushTimeoutMs: number;
  recoveryMinSessionMs: number;
  tickGapWarnMs: number;
}

export interface FocusEngineDeps {
  clock: Clock;
  timers: TimerPort;
  store: FocusStorePort;
  logger: Logger;
  timings?: Partial<FocusTimings>;
}
