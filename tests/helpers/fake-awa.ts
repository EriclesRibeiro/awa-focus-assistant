import { vi, type Mock } from 'vitest';
import type { AppInfo } from '@shared/contracts/app';
import type { AwaApi } from '@shared/contracts/awa-api';
import type { BarBootstrap, BarState } from '@shared/contracts/bar';
import type { IpcResult } from '@shared/contracts/ipc';
import type { BarMode } from '@shared/domain/window';
import type {
  SettingsConnectInput,
  SettingsRenewPatInput,
  SettingsSaveInput,
  SettingsState,
} from '@shared/contracts/settings';
import type {
  ConnectionView,
  DetailsResult,
  RefreshResult,
  WorkItemSummary,
} from '@shared/domain/ado';
import type {
  FocusSnapshot,
  FocusTick,
  FocusWarning,
  SelectTaskResult,
  WorkItemTotal,
} from '@shared/domain/focus';

const NOW = '2026-11-20T12:00:00.000Z';

export const FAKE_TASKS: WorkItemSummary[] = [
  {
    workItemId: 4821,
    title: 'Refatorar fluxo de autenticação',
    state: 'Em andamento',
    category: 'InProgress',
    workItemType: 'User Story',
    url: 'https://dev.azure.com/Contoso/Portal/_workitems/edit/4821',
    changedAtUtc: NOW,
  },
  {
    workItemId: 4822,
    title: 'Corrigir timeout de sessão',
    state: 'Em andamento',
    category: 'InProgress',
    workItemType: 'Bug',
    url: 'https://dev.azure.com/Contoso/Portal/_workitems/edit/4822',
    changedAtUtc: NOW,
  },
  {
    workItemId: 4823,
    title: 'Revisar critérios de aceite',
    state: 'Proposto',
    category: 'Proposed',
    workItemType: 'Task',
    url: 'https://dev.azure.com/Contoso/Portal/_workitems/edit/4823',
    changedAtUtc: NOW,
  },
];

export const FAKE_CONNECTION: ConnectionView = {
  status: 'connected',
  lastRefreshAtUtc: NOW,
  nextRefreshAllowedAtUtc: null,
};

export function createBarState(overrides: Partial<BarState> = {}): BarState {
  return {
    revision: 1,
    scope: { organization: 'Contoso', project: 'Portal' },
    connection: FAKE_CONNECTION,
    cache: {
      fetchedAtUtc: NOW,
      stale: false,
      items: FAKE_TASKS,
    },
    pendingTransition: null,
    warnings: [],
    anchor: 'top',
    ...overrides,
  };
}

export function createFocusSnapshot(overrides: Partial<FocusSnapshot> = {}): FocusSnapshot {
  return {
    revision: 1,
    focus: {
      workItemId: 4821,
      sessionId: 'session-1',
      startedAtUtc: NOW,
      elapsedMs: 125_000,
      totalMs: 1_920_000,
      suspended: false,
    },
    updatedAtUtc: NOW,
    ...overrides,
  };
}

export function createBootstrap(overrides: Partial<BarBootstrap> = {}): BarBootstrap {
  return {
    state: createBarState(),
    focus: createFocusSnapshot(),
    ...overrides,
  };
}

export function createSettingsState(overrides: Partial<SettingsState> = {}): SettingsState {
  return {
    revision: 1,
    scope: { organization: 'Contoso', project: 'Portal' },
    config: { automationEnabled: true, globalShortcut: null, barAnchor: 'top' },
    connection: { ...FAKE_CONNECTION, hasPat: true },
    pendingTransition: null,
    warnings: [],
    ...overrides,
  };
}

export function createDetails(overrides: Partial<DetailsResult> = {}): DetailsResult {
  return {
    details: {
      workItemId: 4821,
      descriptionText: 'Descrição da task.',
      acceptanceCriteriaText: 'Critério 1\nCritério 2',
      fetchedAtUtc: NOW,
    },
    source: 'network',
    stale: false,
    ...overrides,
  };
}

export function createRefreshResult(overrides: Partial<RefreshResult> = {}): RefreshResult {
  return {
    source: 'network',
    items: FAKE_TASKS,
    fetchedAtUtc: NOW,
    stale: false,
    warnings: [],
    ...overrides,
  };
}

export const OK_INFO: IpcResult<AppInfo> = {
  ok: true,
  value: { version: '0.1.0', platform: 'win32' },
};

type Listener<T> = (value: T) => void;

function emitter<T>() {
  const listeners = new Set<Listener<T>>();
  return {
    subscribe: (listener: Listener<T>): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit: (value: T): void => {
      for (const listener of listeners) {
        listener(value);
      }
    },
  };
}

export interface FakeAwa {
  api: AwaApi;
  getInfo: Mock<() => Promise<IpcResult<AppInfo>>>;
  openSettings: Mock<() => Promise<IpcResult<{ opened: boolean }>>>;
  getState: Mock<() => Promise<IpcResult<BarBootstrap>>>;
  selectTask: Mock<(workItemId: number, commandId: string) => Promise<IpcResult<SelectTaskResult>>>;
  getTotals: Mock<
    (workItemIds: number[]) => Promise<IpcResult<{ revision: number; totals: WorkItemTotal[] }>>
  >;
  refresh: Mock<(reason: 'open' | 'expand' | 'manual') => Promise<IpcResult<RefreshResult>>>;
  getDetails: Mock<(workItemId: number) => Promise<IpcResult<DetailsResult>>>;
  setMode: Mock<(mode: BarMode) => Promise<IpcResult<{ mode: BarMode }>>>;
  setPaused: Mock<(paused: boolean) => Promise<IpcResult<{ paused: boolean }>>>;
  retryTransition: Mock<() => Promise<IpcResult<{ attempted: boolean }>>>;
  openWorkItem: Mock<(workItemId: number) => Promise<IpcResult<{ opened: boolean }>>>;
  settingsGetState: Mock<() => Promise<IpcResult<SettingsState>>>;
  settingsConnect: Mock<(input: SettingsConnectInput) => Promise<IpcResult<SettingsState>>>;
  settingsRenewPat: Mock<(input: SettingsRenewPatInput) => Promise<IpcResult<SettingsState>>>;
  settingsSave: Mock<(input: SettingsSaveInput) => Promise<IpcResult<SettingsState>>>;
  changeProject: Mock<
    (input: { project: string; commandId: string }) => Promise<IpcResult<SettingsState>>
  >;
  changeOrganization: Mock<(input: SettingsConnectInput) => Promise<IpcResult<SettingsState>>>;
  openTokenPage: Mock<() => Promise<IpcResult<{ opened: boolean }>>>;
  emitSnapshot: (snapshot: FocusSnapshot) => void;
  emitTick: (tick: FocusTick) => void;
  emitBarState: (state: BarState) => void;
  emitWarning: (warning: FocusWarning) => void;
  emitSettingsState: (state: SettingsState) => void;
}

export function createFakeAwa(
  overrides: {
    getInfo?: Mock<() => Promise<IpcResult<AppInfo>>>;
    openSettings?: Mock<() => Promise<IpcResult<{ opened: boolean }>>>;
    bootstrap?: BarBootstrap;
    settingsState?: SettingsState;
  } = {},
): FakeAwa {
  let settingsRevision = overrides.settingsState?.revision ?? 1;
  let settingsState = overrides.settingsState ?? createSettingsState();
  const bootstrap = overrides.bootstrap ?? createBootstrap();
  const snapshotEvents = emitter<FocusSnapshot>();
  const tickEvents = emitter<FocusTick>();
  const stateEvents = emitter<BarState>();
  const warningEvents = emitter<FocusWarning>();
  const settingsEvents = emitter<SettingsState>();

  const getInfo =
    overrides.getInfo ?? vi.fn<() => Promise<IpcResult<AppInfo>>>().mockResolvedValue(OK_INFO);
  const openSettings =
    overrides.openSettings ??
    vi
      .fn<() => Promise<IpcResult<{ opened: boolean }>>>()
      .mockResolvedValue({ ok: true, value: { opened: true } });

  const getState = vi
    .fn<() => Promise<IpcResult<BarBootstrap>>>()
    .mockResolvedValue({ ok: true, value: bootstrap });
  const selectTask = vi
    .fn<(workItemId: number, commandId: string) => Promise<IpcResult<SelectTaskResult>>>()
    .mockImplementation((workItemId) =>
      Promise.resolve({
        ok: true,
        value: {
          changed: true,
          snapshot: createFocusSnapshot({
            revision: bootstrap.focus.revision + 1,
            focus: {
              workItemId,
              sessionId: `session-${workItemId}`,
              startedAtUtc: NOW,
              elapsedMs: 0,
              totalMs: 0,
              suspended: false,
            },
          }),
          persistence: 'persisted',
        },
      }),
    );
  const getTotals = vi
    .fn<
      (workItemIds: number[]) => Promise<IpcResult<{ revision: number; totals: WorkItemTotal[] }>>
    >()
    .mockImplementation((ids) =>
      Promise.resolve({
        ok: true,
        value: {
          revision: bootstrap.focus.revision,
          totals: ids.map((workItemId) => ({
            workItemId,
            totalMs: workItemId === 4821 ? 1_920_000 : 300_000,
          })),
        },
      }),
    );
  const refresh = vi
    .fn<(reason: 'open' | 'expand' | 'manual') => Promise<IpcResult<RefreshResult>>>()
    .mockResolvedValue({ ok: true, value: createRefreshResult() });
  const getDetails = vi
    .fn<(workItemId: number) => Promise<IpcResult<DetailsResult>>>()
    .mockResolvedValue({ ok: true, value: createDetails() });
  const setMode = vi
    .fn<(mode: BarMode) => Promise<IpcResult<{ mode: BarMode }>>>()
    .mockImplementation((mode) => Promise.resolve({ ok: true, value: { mode } }));
  const setPaused = vi
    .fn<(paused: boolean) => Promise<IpcResult<{ paused: boolean }>>>()
    .mockImplementation((paused) => Promise.resolve({ ok: true, value: { paused } }));
  const retryTransition = vi
    .fn<() => Promise<IpcResult<{ attempted: boolean }>>>()
    .mockResolvedValue({ ok: true, value: { attempted: true } });
  const openWorkItem = vi
    .fn<(workItemId: number) => Promise<IpcResult<{ opened: boolean }>>>()
    .mockResolvedValue({ ok: true, value: { opened: true } });

  const applySettings = (next: SettingsState): IpcResult<SettingsState> => {
    settingsState = next;
    settingsEvents.emit(next);
    return { ok: true, value: next };
  };
  const settingsGetState = vi
    .fn<() => Promise<IpcResult<SettingsState>>>()
    .mockImplementation(() => Promise.resolve({ ok: true, value: settingsState }));
  const settingsConnect = vi
    .fn<(input: SettingsConnectInput) => Promise<IpcResult<SettingsState>>>()
    .mockImplementation((input) =>
      Promise.resolve(
        applySettings({
          ...settingsState,
          revision: ++settingsRevision,
          scope: { organization: input.organization, project: input.project },
          connection: { ...FAKE_CONNECTION, hasPat: true },
        }),
      ),
    );
  const settingsRenewPat = vi
    .fn<(input: SettingsRenewPatInput) => Promise<IpcResult<SettingsState>>>()
    .mockImplementation(() =>
      Promise.resolve(
        applySettings({
          ...settingsState,
          revision: ++settingsRevision,
          connection: { ...FAKE_CONNECTION, hasPat: true },
        }),
      ),
    );
  const settingsSave = vi
    .fn<(input: SettingsSaveInput) => Promise<IpcResult<SettingsState>>>()
    .mockImplementation((input) =>
      Promise.resolve(
        applySettings({
          ...settingsState,
          revision: ++settingsRevision,
          config: {
            automationEnabled: input.automationEnabled ?? settingsState.config.automationEnabled,
            globalShortcut:
              input.globalShortcut === undefined
                ? settingsState.config.globalShortcut
                : input.globalShortcut,
            barAnchor: input.barAnchor ?? settingsState.config.barAnchor,
          },
        }),
      ),
    );
  const changeProject = vi
    .fn<(input: { project: string; commandId: string }) => Promise<IpcResult<SettingsState>>>()
    .mockImplementation((input) => {
      const scope = settingsState.scope ? { ...settingsState.scope, project: input.project } : null;
      return Promise.resolve(
        applySettings({
          ...settingsState,
          revision: ++settingsRevision,
          scope,
        }),
      );
    });
  const changeOrganization = vi
    .fn<(input: SettingsConnectInput) => Promise<IpcResult<SettingsState>>>()
    .mockImplementation((input) =>
      Promise.resolve(
        applySettings({
          ...settingsState,
          revision: ++settingsRevision,
          scope: { organization: input.organization, project: input.project },
        }),
      ),
    );
  const openTokenPage = vi
    .fn<() => Promise<IpcResult<{ opened: boolean }>>>()
    .mockResolvedValue({ ok: true, value: { opened: true } });

  const api: AwaApi = {
    bar: {
      getState,
      selectTask,
      getTotals,
      refresh,
      getDetails,
      setMode,
      setPaused,
      retryTransition,
      openWorkItem,
      openSettings,
      onSnapshot: snapshotEvents.subscribe,
      onTick: tickEvents.subscribe,
      onState: stateEvents.subscribe,
      onWarning: warningEvents.subscribe,
    },
    settings: {
      getState: settingsGetState,
      connect: settingsConnect,
      renewPat: settingsRenewPat,
      save: settingsSave,
      changeProject,
      changeOrganization,
      openTokenPage,
      onState: settingsEvents.subscribe,
    },
    app: {
      getInfo,
    },
  };

  return {
    api,
    getInfo,
    openSettings,
    getState,
    selectTask,
    getTotals,
    refresh,
    getDetails,
    setMode,
    setPaused,
    retryTransition,
    openWorkItem,
    settingsGetState,
    settingsConnect,
    settingsRenewPat,
    settingsSave,
    changeProject,
    changeOrganization,
    openTokenPage,
    emitSnapshot: snapshotEvents.emit,
    emitTick: tickEvents.emit,
    emitBarState: stateEvents.emit,
    emitWarning: warningEvents.emit,
    emitSettingsState: settingsEvents.emit,
  };
}
