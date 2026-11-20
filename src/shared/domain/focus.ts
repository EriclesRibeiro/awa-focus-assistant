export interface Disposable {
  dispose(): void;
}

export type StoreMode = 'read-write' | 'read-only';

export interface StoreWarning {
  code: string;
  severity: 'info' | 'warn' | 'error';
  atUtc: string;
  file?: 'state' | 'sessions' | 'cache';
  detail?: string;
}

export type SessionEndReason = 'switch' | 'app-exit' | 'crash-recovery' | 'scope-change';

export interface ActiveSessionRef {
  id: string;
  workItemId: number;
  startedAtUtc: string;
}

export interface FocusCheckpoint {
  sessionId: string;
  workItemId: number;
  atUtc: string;
  elapsedMs: number;
  suspended: boolean;
}

export interface PersistedFocus {
  workItemId: number;
  pinnedAtUtc: string;
  activeSession: ActiveSessionRef | null;
  checkpoint: FocusCheckpoint | null;
}

export interface SessionRecord {
  id: string;
  workItemId: number;
  startedAtUtc: string;
  endedAtUtc: string;
  durationMs: number;
  endReason: SessionEndReason;
}

export interface FocusView {
  workItemId: number;
  sessionId: string;
  startedAtUtc: string;
  elapsedMs: number;
  totalMs: number;
  suspended: boolean;
}

export interface FocusSnapshot {
  revision: number;
  focus: FocusView | null;
  updatedAtUtc: string;
}

export interface FocusTick {
  sessionId: string;
  workItemId: number;
  elapsedMs: number;
  totalMs: number;
  atUtc: string;
}

export interface WorkItemTotal {
  workItemId: number;
  totalMs: number;
}

export type FocusWarningCode =
  | 'FOCUS_STORE_READ_ONLY'
  | 'FOCUS_RECOVERY_REPAIRED'
  | 'FOCUS_CLOCK_ANOMALY'
  | 'FOCUS_CHECKPOINT_FAILED'
  | 'FOCUS_SESSION_DISCARDED';

export interface FocusWarning {
  code: FocusWarningCode;
  severity: 'warn' | 'error';
  message: string;
  atUtc: string;
  commandId?: string;
}

export interface SessionStartedEvent {
  sessionId: string;
  workItemId: number;
  startedAtUtc: string;
  cause: 'select' | 'restore';
  commandId?: string;
}

export interface SelectTaskCommand {
  workItemId: number;
  commandId: string;
  source: 'bar';
}

export interface SelectTaskResult {
  changed: boolean;
  snapshot: FocusSnapshot;
  endedSessionId?: string;
  persistence: 'persisted' | 'pending' | 'read-only';
  warning?: StoreWarning;
}

export interface RestoreInput {
  focus: PersistedFocus | null;
  sessions: readonly SessionRecord[];
  storeMode: StoreMode;
  warnings: readonly StoreWarning[];
}

export interface RestoreResult {
  restoredWorkItemId: number | null;
  startedSessionId: string | null;
  recoveredCrash: boolean;
  synthesizedSessionId: string | null;
  discardedMs: number;
}

export interface ShutdownResult {
  endedSessionId: string | null;
  durationMs: number;
  persisted: boolean;
}

export interface ScopeChangeResult {
  cleared: boolean;
  persisted: boolean;
  warning?: StoreWarning;
}

export interface FocusEngineEvents {
  snapshot: FocusSnapshot;
  tick: FocusTick;
  warning: FocusWarning;
  sessionStarted: SessionStartedEvent;
}
