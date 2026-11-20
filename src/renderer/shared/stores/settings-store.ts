import type { AwaApi } from '@shared/contracts/awa-api';
import type { IpcError, IpcResult } from '@shared/contracts/ipc';
import type {
  SettingsChangeProjectInput,
  SettingsConnectInput,
  SettingsRenewPatInput,
  SettingsSaveInput,
  SettingsState,
} from '@shared/contracts/settings';
import { applyState } from './revision';

export type SettingsStatus = 'loading' | 'ready' | 'error';

export interface SettingsStoreSnapshot {
  status: SettingsStatus;
  state: SettingsState | null;
  error: IpcError | null;
}

export class SettingsStore {
  private snapshot: SettingsStoreSnapshot = {
    status: 'loading',
    state: null,
    error: null,
  };
  private readonly listeners = new Set<() => void>();
  private unsubs: Array<() => void> = [];
  private started = false;
  private generation = 0;

  constructor(private readonly api: AwaApi['settings']) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SettingsStoreSnapshot => this.snapshot;

  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    const generation = ++this.generation;
    this.unsubs.push(
      this.api.onState((state) => {
        this.applyState(state);
      }),
    );

    let result: IpcResult<SettingsState>;
    try {
      result = await this.api.getState();
    } catch {
      result = { ok: false, error: internalError() };
    }

    if (generation !== this.generation || !this.started) {
      return;
    }

    if (!result.ok) {
      this.update({ status: 'error', error: result.error });
      return;
    }

    this.applyState(result.value);
    this.update({ status: 'ready', error: null });
  }

  dispose(): void {
    this.started = false;
    this.generation += 1;
    for (const unsubscribe of this.unsubs) {
      unsubscribe();
    }
    this.unsubs = [];
  }

  connect(input: SettingsConnectInput): Promise<IpcResult<SettingsState>> {
    return this.run(() => this.api.connect(input));
  }

  renewPat(input: SettingsRenewPatInput): Promise<IpcResult<SettingsState>> {
    return this.run(() => this.api.renewPat(input));
  }

  save(input: SettingsSaveInput): Promise<IpcResult<SettingsState>> {
    return this.run(() => this.api.save(input));
  }

  changeProject(input: SettingsChangeProjectInput): Promise<IpcResult<SettingsState>> {
    return this.run(() => this.api.changeProject(input));
  }

  changeOrganization(input: SettingsConnectInput): Promise<IpcResult<SettingsState>> {
    return this.run(() => this.api.changeOrganization(input));
  }

  async openTokenPage(): Promise<IpcResult<{ opened: boolean }>> {
    try {
      return await this.api.openTokenPage();
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  private async run(
    operation: () => Promise<IpcResult<SettingsState>>,
  ): Promise<IpcResult<SettingsState>> {
    let result: IpcResult<SettingsState>;
    try {
      result = await operation();
    } catch {
      return { ok: false, error: internalError() };
    }

    if (result.ok) {
      this.applyState(result.value);
    }
    return result;
  }

  private applyState(state: SettingsState): void {
    const next = applyState(this.snapshot.state, state);
    if (next === this.snapshot.state) {
      return;
    }
    this.update({ state: next, status: 'ready', error: null });
  }

  private update(partial: Partial<SettingsStoreSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function internalError(): IpcError {
  return {
    code: 'IPC_INTERNAL',
    message: 'Falha interna na interface.',
    retryable: false,
  };
}
