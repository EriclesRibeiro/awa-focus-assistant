import type { AppInfo } from '@shared/contracts/app';
import type { AwaApi } from '@shared/contracts/awa-api';
import type { BarBootstrap, BarState } from '@shared/contracts/bar';
import type { IpcResult } from '@shared/contracts/ipc';
import type { BarMode } from '@shared/domain/window';
import type {
  SettingsChangeProjectInput,
  SettingsConnectInput,
  SettingsRenewPatInput,
  SettingsSaveInput,
  SettingsState,
} from '@shared/contracts/settings';
import type { DetailsResult, RefreshResult } from '@shared/domain/ado';
import type {
  FocusSnapshot,
  FocusTick,
  FocusWarning,
  SelectTaskResult,
  WorkItemTotal,
} from '@shared/domain/focus';

export const PRELOAD_CHANNELS = {
  barGetState: 'bar:getState',
  focusSelect: 'focus:select',
  focusTotals: 'focus:totals',
  cacheRefresh: 'cache:refresh',
  detailsGet: 'details:get',
  barSetMode: 'bar:setMode',
  focusSetPaused: 'focus:setPaused',
  retryTransition: 'warning:retryTransition',
  workItemOpen: 'workitem:open',
  barOpenSettings: 'bar:openSettings',
  settingsGetState: 'settings:getState',
  settingsConnect: 'settings:connect',
  settingsRenewPat: 'settings:renewPat',
  settingsSave: 'settings:save',
  settingsChangeProject: 'settings:changeProject',
  settingsChangeOrganization: 'settings:changeOrganization',
  settingsOpenTokenPage: 'settings:openTokenPage',
  appGetInfo: 'app:getInfo',
} as const;

export const PRELOAD_EVENTS = {
  focusSnapshot: 'focus:snapshot',
  focusTick: 'focus:tick',
  focusWarning: 'focus:warning',
  barState: 'bar:state',
  settingsState: 'settings:state',
} as const;

export interface AwaIpcInvoker {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on(channel: string, listener: (payload: unknown) => void): () => void;
}

export function createAwaApi(ipcRenderer: AwaIpcInvoker): AwaApi {
  const invoke = <T>(channel: string, payload: unknown = {}) =>
    ipcRenderer.invoke(channel, payload) as Promise<IpcResult<T>>;
  const subscribe = <T>(channel: string, callback: (value: T) => void) =>
    ipcRenderer.on(channel, (payload) => {
      callback(payload as T);
    });

  const bar = {
    getState: () => invoke<BarBootstrap>(PRELOAD_CHANNELS.barGetState),
    selectTask: (workItemId: number, commandId: string) =>
      invoke<SelectTaskResult>(PRELOAD_CHANNELS.focusSelect, {
        workItemId,
        commandId,
      }),
    getTotals: (workItemIds: number[]) =>
      invoke<{ revision: number; totals: WorkItemTotal[] }>(PRELOAD_CHANNELS.focusTotals, {
        workItemIds,
      }),
    refresh: (reason: 'open' | 'expand' | 'manual') =>
      invoke<RefreshResult>(PRELOAD_CHANNELS.cacheRefresh, { reason }),
    getDetails: (workItemId: number) =>
      invoke<DetailsResult>(PRELOAD_CHANNELS.detailsGet, { workItemId }),
    setMode: (mode: BarMode) =>
      invoke<{ mode: BarMode }>(PRELOAD_CHANNELS.barSetMode, {
        mode,
      }),
    setPaused: (paused: boolean) =>
      invoke<{ paused: boolean }>(PRELOAD_CHANNELS.focusSetPaused, {
        paused,
      }),
    retryTransition: () => invoke<{ attempted: boolean }>(PRELOAD_CHANNELS.retryTransition),
    openWorkItem: (workItemId: number) =>
      invoke<{ opened: boolean }>(PRELOAD_CHANNELS.workItemOpen, {
        workItemId,
      }),
    openSettings: () => invoke<{ opened: boolean }>(PRELOAD_CHANNELS.barOpenSettings),
    onSnapshot: (callback: (snapshot: FocusSnapshot) => void) =>
      subscribe(PRELOAD_EVENTS.focusSnapshot, callback),
    onTick: (callback: (tick: FocusTick) => void) => subscribe(PRELOAD_EVENTS.focusTick, callback),
    onState: (callback: (state: BarState) => void) => subscribe(PRELOAD_EVENTS.barState, callback),
    onWarning: (callback: (warning: FocusWarning) => void) =>
      subscribe(PRELOAD_EVENTS.focusWarning, callback),
  };

  const settings = {
    getState: () => invoke<SettingsState>(PRELOAD_CHANNELS.settingsGetState),
    connect: (input: SettingsConnectInput) =>
      invoke<SettingsState>(PRELOAD_CHANNELS.settingsConnect, input),
    renewPat: (input: SettingsRenewPatInput) =>
      invoke<SettingsState>(PRELOAD_CHANNELS.settingsRenewPat, input),
    save: (input: SettingsSaveInput) => invoke<SettingsState>(PRELOAD_CHANNELS.settingsSave, input),
    changeProject: (input: SettingsChangeProjectInput) =>
      invoke<SettingsState>(PRELOAD_CHANNELS.settingsChangeProject, input),
    changeOrganization: (input: SettingsConnectInput) =>
      invoke<SettingsState>(PRELOAD_CHANNELS.settingsChangeOrganization, input),
    openTokenPage: () => invoke<{ opened: boolean }>(PRELOAD_CHANNELS.settingsOpenTokenPage),
    onState: (callback: (state: SettingsState) => void) =>
      subscribe(PRELOAD_EVENTS.settingsState, callback),
  };

  const app = {
    getInfo: () => invoke<AppInfo>(PRELOAD_CHANNELS.appGetInfo),
  };

  return deepFreeze({ bar, settings, app });
}

function deepFreeze<T extends object>(value: T): T {
  Object.freeze(value);
  for (const nested of Object.values(value as Record<string, unknown>)) {
    if (nested && typeof nested === 'object') {
      Object.freeze(nested);
    }
  }
  return value;
}
