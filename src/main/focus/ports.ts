import type { Disposable } from '@shared/domain/focus';
import type { CommitOutcome, FocusCommit, StoreStatus } from '@shared/domain/store';

export type { CommitOutcome, FocusCommit, StoreStatus };

export interface Clock {
  nowMonoMs(): number;
  nowUtc(): string;
}

export interface TimerPort {
  every(intervalMs: number, callback: () => void): Disposable;
  after(delayMs: number, callback: () => void): Disposable;
}

export interface FocusStorePort {
  commitFocus(change: FocusCommit): Promise<CommitOutcome>;
  status(): StoreStatus;
}

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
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
