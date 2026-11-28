import type { ConnectionView } from '../domain/ado';
import type { PersistedConfig } from '../domain/store';
import type { BarAnchor } from '../domain/window';
import type { PendingTransitionView, ScopeView, WarningView } from './bar';

export interface SettingsConnectInput {
  organization: string;
  project: string;
  pat: string;
  commandId: string;
}

export interface SettingsRenewPatInput {
  pat: string;
  commandId: string;
}

export interface SettingsSaveInput {
  automationEnabled?: boolean;
  globalShortcut?: string | null;
  barAnchor?: BarAnchor;
  commandId: string;
}

export interface SettingsChangeProjectInput {
  project: string;
  commandId: string;
}

export interface SettingsState {
  revision: number;
  scope: ScopeView | null;
  config: PersistedConfig;
  connection: ConnectionView & { hasPat: boolean };
  pendingTransition: PendingTransitionView | null;
  warnings: WarningView[];
}
