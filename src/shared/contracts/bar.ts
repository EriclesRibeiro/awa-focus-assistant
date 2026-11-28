import type { AdoWarning, CacheView, ConnectionView } from '../domain/ado';
import type { FocusSnapshot } from '../domain/focus';
import type { BarAnchor } from '../domain/window';

export interface PendingTransitionView {
  workItemId: number;
  toState: string;
  attempts: number;
  lastErrorCode: string;
  updatedAtUtc: string;
}

export type WarningAction = 'none' | 'retry' | 'renew-pat' | 'reconnect' | 'open-settings';

export interface WarningView {
  id: string;
  code: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  action: WarningAction;
  workItemId?: number;
}

export interface ScopeView {
  organization: string;
  project: string;
}

export interface BarState {
  revision: number;
  scope: ScopeView | null;
  connection: ConnectionView;
  cache: CacheView;
  pendingTransition: PendingTransitionView | null;
  warnings: WarningView[];
  /** Borda em que a barra encosta; o renderer usa para saber qual lado é reto. */
  anchor: BarAnchor;
}

export interface BarBootstrap {
  state: BarState;
  focus: FocusSnapshot;
}

export type { AdoWarning };
