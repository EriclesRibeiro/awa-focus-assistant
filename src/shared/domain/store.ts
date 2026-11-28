import type { PersistedFocus, SessionRecord, StoreMode, StoreWarning } from './focus';
import type { BarAnchor } from './window';

export interface StoreStatus {
  mode: StoreMode;
  schemaVersion: number;
  lastErrorCode: string | null;
  retryAtUtc: string | null;
}

export interface CommitOutcome {
  persisted: boolean;
  stateWritten: boolean;
  mode: StoreMode;
  warning?: StoreWarning;
}

export interface FocusCommit {
  focus: PersistedFocus | null;
  appendSessions: readonly SessionRecord[];
  reason: 'select' | 'checkpoint' | 'suspend' | 'resume' | 'shutdown' | 'recovery' | 'scope-change';
  commandId?: string;
}

export interface PersistedScope {
  organization: string;
  project: string;
  scopeKey: string;
  projectKey: string;
}

export interface PersistedConfig {
  automationEnabled: boolean;
  globalShortcut: string | null;
  barAnchor: BarAnchor;
}

export interface PersistedCacheData {
  fetchedAtUtc: string | null;
  items: readonly CachedWorkItem[];
}

export interface CachedWorkItem {
  workItemId: number;
  title: string;
  state: string;
  category: 'Proposed' | 'InProgress' | 'Resolved' | 'Completed' | 'Removed' | 'Unknown';
  workItemType: string;
  url: string;
  changedAtUtc: string | null;
}

export interface PendingTransition {
  workItemId: number;
  fromState: string;
  toState: string;
  lastErrorCode: string;
  attempts: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface Notice {
  id: string;
  code: string;
  severity: 'info' | 'warn' | 'error';
  createdAtUtc: string;
  dismissedAtUtc: string | null;
  context?: {
    workItemId?: number;
    errorCode?: string;
  };
}

export interface PersistedState {
  meta: {
    appVersion: string;
    createdAtUtc: string;
    updatedAtUtc: string;
    lastWriter: 'focus' | 'config' | 'transition' | 'notices' | 'recovery' | 'outbox' | 'init';
  };
  scope: PersistedScope | null;
  config: PersistedConfig;
  focus: PersistedFocus | null;
  pendingTransition: PendingTransition | null;
  notices: readonly Notice[];
}

export interface StoreLoadResult {
  state: PersistedState;
  sessions: readonly SessionRecord[];
  cache: PersistedCacheData;
  status: StoreStatus;
  warnings: readonly StoreWarning[];
}
