import type { CacheView, DetailsResult, RefreshResult, WorkItemSummary } from '../domain/ado';
import type {
  FocusSnapshot,
  FocusTick,
  FocusWarning,
  SelectTaskResult,
  WorkItemTotal,
} from '../domain/focus';
import type { AppInfo } from './app';
import type { BarBootstrap, BarState } from './bar';
import type { IpcResult } from './ipc';
import type { BarMode } from '../domain/window';
import type {
  SettingsChangeProjectInput,
  SettingsConnectInput,
  SettingsRenewPatInput,
  SettingsSaveInput,
  SettingsState,
} from './settings';

export type { CacheView, WorkItemSummary };

export interface AwaApi {
  bar: {
    getState(): Promise<IpcResult<BarBootstrap>>;
    selectTask(workItemId: number, commandId: string): Promise<IpcResult<SelectTaskResult>>;
    getTotals(
      workItemIds: number[],
    ): Promise<IpcResult<{ revision: number; totals: WorkItemTotal[] }>>;
    refresh(reason: 'open' | 'expand' | 'manual'): Promise<IpcResult<RefreshResult>>;
    getDetails(workItemId: number): Promise<IpcResult<DetailsResult>>;
    setMode(mode: BarMode): Promise<IpcResult<{ mode: BarMode }>>;
    setPaused(paused: boolean): Promise<IpcResult<{ paused: boolean }>>;
    retryTransition(): Promise<IpcResult<{ attempted: boolean }>>;
    openWorkItem(workItemId: number): Promise<IpcResult<{ opened: boolean }>>;
    openSettings(): Promise<IpcResult<{ opened: boolean }>>;
    onSnapshot(cb: (snapshot: FocusSnapshot) => void): () => void;
    onTick(cb: (tick: FocusTick) => void): () => void;
    onState(cb: (state: BarState) => void): () => void;
    onWarning(cb: (warning: FocusWarning) => void): () => void;
  };
  settings: {
    getState(): Promise<IpcResult<SettingsState>>;
    connect(input: SettingsConnectInput): Promise<IpcResult<SettingsState>>;
    renewPat(input: SettingsRenewPatInput): Promise<IpcResult<SettingsState>>;
    save(input: SettingsSaveInput): Promise<IpcResult<SettingsState>>;
    changeProject(input: SettingsChangeProjectInput): Promise<IpcResult<SettingsState>>;
    changeOrganization(input: SettingsConnectInput): Promise<IpcResult<SettingsState>>;
    openTokenPage(): Promise<IpcResult<{ opened: boolean }>>;
    onState(cb: (state: SettingsState) => void): () => void;
  };
  app: {
    getInfo(): Promise<IpcResult<AppInfo>>;
  };
}
