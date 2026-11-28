import type { AwaApi } from '@shared/contracts/awa-api';
import type { BarBootstrap, BarState } from '@shared/contracts/bar';
import type { IpcError, IpcResult } from '@shared/contracts/ipc';
import type { DetailsResult } from '@shared/domain/ado';
import type { BarMode } from '@shared/domain/window';
import type {
  FocusSnapshot,
  FocusTick,
  SelectTaskResult,
  WorkItemTotal,
} from '@shared/domain/focus';
import { newCommandId } from '../format/command-id';
import { applyState } from './revision';
import { TickStore } from './tick-store';

export type BarStatus = 'loading' | 'ready' | 'error';

export interface DetailsEntry {
  status: 'loading' | 'ready' | 'error';
  result: DetailsResult | null;
  error: IpcError | null;
}

export interface BarStoreSnapshot {
  status: BarStatus;
  state: BarState | null;
  focus: FocusSnapshot | null;
  error: IpcError | null;
  details: ReadonlyMap<number, DetailsEntry>;
  totals: ReadonlyMap<number, number>;
}

export class BarStore {
  readonly ticks = new TickStore();
  private snapshot: BarStoreSnapshot = {
    status: 'loading',
    state: null,
    focus: null,
    error: null,
    details: new Map(),
    totals: new Map(),
  };
  private readonly listeners = new Set<() => void>();
  private unsubs: Array<() => void> = [];
  private started = false;
  private generation = 0;
  private totalsRevision = -1;

  constructor(private readonly api: AwaApi['bar']) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): BarStoreSnapshot => this.snapshot;

  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    const generation = ++this.generation;
    this.attach();

    let result: IpcResult<BarBootstrap>;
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

    this.applyState(result.value.state);
    this.applyFocus(result.value.focus);
    this.update({ status: 'ready', error: null });

    if (result.value.state.scope) {
      void this.api
        .refresh('open')
        .then((refresh) => {
          if (!refresh.ok) {
            this.update({ error: refresh.error });
          }
          return undefined;
        })
        .catch(() => undefined);
    }
  }

  dispose(): void {
    this.started = false;
    this.generation += 1;
    for (const unsubscribe of this.unsubs) {
      unsubscribe();
    }
    this.unsubs = [];
  }

  async refresh(reason: 'open' | 'expand' | 'manual'): Promise<IpcResult<unknown>> {
    try {
      return await this.api.refresh(reason);
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  async loadTotals(ids: readonly number[]): Promise<void> {
    const workItemIds = [...new Set(ids)].filter((id) => id > 0);
    if (workItemIds.length === 0) {
      return;
    }

    let result: IpcResult<{ revision: number; totals: WorkItemTotal[] }>;
    try {
      result = await this.api.getTotals(workItemIds);
    } catch {
      return;
    }

    if (!result.ok || result.value.revision < this.totalsRevision) {
      return;
    }

    this.totalsRevision = result.value.revision;
    const totals = new Map(this.snapshot.totals);
    for (const total of result.value.totals) {
      totals.set(total.workItemId, total.totalMs);
    }
    this.update({ totals });
  }

  async loadDetails(workItemId: number): Promise<void> {
    const current = this.snapshot.details.get(workItemId);
    if (current && current.status !== 'error') {
      return;
    }

    this.setDetails(workItemId, {
      status: 'loading',
      result: null,
      error: null,
    });

    let result: IpcResult<DetailsResult>;
    try {
      result = await this.api.getDetails(workItemId);
    } catch {
      result = { ok: false, error: internalError() };
    }

    if (result.ok) {
      this.setDetails(workItemId, {
        status: 'ready',
        result: result.value,
        error: null,
      });
      return;
    }

    this.setDetails(workItemId, {
      status: 'error',
      result: null,
      error: result.error,
    });
  }

  async selectTask(workItemId: number): Promise<IpcResult<SelectTaskResult>> {
    let result: IpcResult<SelectTaskResult>;
    try {
      result = await this.api.selectTask(workItemId, newCommandId());
    } catch {
      return { ok: false, error: internalError() };
    }

    if (result.ok) {
      this.applyFocus(result.value.snapshot);
      void this.loadTotals([workItemId]);
    }
    return result;
  }

  async retryTransition(): Promise<IpcResult<unknown>> {
    try {
      return await this.api.retryTransition();
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  async setPaused(paused: boolean): Promise<IpcResult<unknown>> {
    try {
      return await this.api.setPaused(paused);
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  async setMode(mode: BarMode): Promise<IpcResult<unknown>> {
    try {
      return await this.api.setMode(mode);
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  async openWorkItem(workItemId: number): Promise<IpcResult<unknown>> {
    try {
      return await this.api.openWorkItem(workItemId);
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  async openSettings(): Promise<IpcResult<unknown>> {
    try {
      return await this.api.openSettings();
    } catch {
      return { ok: false, error: internalError() };
    }
  }

  private attach(): void {
    this.unsubs.push(
      this.api.onSnapshot((snapshot) => {
        this.applyFocus(snapshot);
      }),
      this.api.onState((state) => {
        this.applyState(state);
      }),
      this.api.onTick((tick) => {
        this.applyTick(tick);
      }),
      this.api.onWarning(() => {
        // O bar:state subsequente carrega o aviso; a assinatura evita perder o sinal.
      }),
    );
  }

  private applyState(state: BarState): void {
    const next = applyState(this.snapshot.state, state);
    if (next === this.snapshot.state) {
      return;
    }
    this.update({ state: next });
  }

  private applyFocus(snapshot: FocusSnapshot): void {
    const next = applyState(this.snapshot.focus, snapshot);
    if (next === this.snapshot.focus) {
      return;
    }
    this.update({ focus: next });
    this.ticks.reset(next.focus?.sessionId ?? null);
  }

  private applyTick(tick: FocusTick): void {
    this.ticks.apply(tick, this.snapshot.focus);
  }

  private setDetails(workItemId: number, entry: DetailsEntry): void {
    const details = new Map(this.snapshot.details);
    details.set(workItemId, entry);
    this.update({ details });
  }

  private update(partial: Partial<BarStoreSnapshot>): void {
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
