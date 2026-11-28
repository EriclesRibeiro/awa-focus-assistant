import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WarningView } from '@shared/contracts/bar';
import type { IpcResult } from '@shared/contracts/ipc';
import type { WorkItemSummary } from '@shared/domain/ado';
import { Button } from '../shared/components/button';
import { InlineError } from '../shared/components/inline-error';
import { Spinner } from '../shared/components/spinner';
import { messageFor } from '../shared/format/errors';
import { formatDuration } from '../shared/format/duration';
import { stateTone } from '../shared/format/state';
import { useExpandedViewport } from '../shared/hooks/use-expanded-viewport';
import { useBarStore } from '../shared/hooks/use-stores';
import { BarStore } from '../shared/stores/bar-store';
import { ExpandedPanel, type PanelTab } from './components/expanded-panel';
import { SignalBar, type BeadState } from './components/signal-bar';
import styles from './styles/bar.module.css';

const PAGE_SIZE = 100;
const SWAP_MS = 900;
const MAX_TOTALS_IDS = 1000;

let defaultStore: BarStore | null = null;

function getDefaultStore(): BarStore {
  defaultStore ??= new BarStore(window.awa.bar);
  return defaultStore;
}

export function BarApp({ store }: { store?: BarStore }) {
  const bar = useMemo(() => store ?? getDefaultStore(), [store]);
  const snapshot = useBarStore(bar);
  const expanded = useExpandedViewport();
  const [tab, setTab] = useState<PanelTab>('tasks');
  const state = snapshot.state;
  const focus = snapshot.focus?.focus ?? null;
  const cache = state?.cache ?? null;
  const [page, setPage] = useState<{
    key: string | null;
    count: number;
  }>({ key: cache?.fetchedAtUtc ?? null, count: PAGE_SIZE });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [warningBusyId, setWarningBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [swapping, setSwapping] = useState(false);
  // Última task que o sinal chegou a mostrar. Vive no BarApp porque o sinal é desmontado quando o
  // painel abre — trocar de task pelo painel precisa animar quando o sinal volta.
  const lastShownTask = useRef<number | null>(null);
  const restoreBarFocus = useRef(false);

  const focusedTask = focus
    ? cache?.items.find((task) => task.workItemId === focus.workItemId)
    : undefined;
  const hasScope = state?.scope !== null && state?.scope !== undefined;
  const hasWarnings = (state?.warnings.length ?? 0) > 0;
  const tasks = useMemo(
    () => orderTasks(cache?.items ?? [], focus?.workItemId),
    [cache?.items, focus?.workItemId],
  );
  const cacheKey = cache?.fetchedAtUtc ?? null;
  const visibleCount = page.key === cacheKey ? page.count : PAGE_SIZE;

  useEffect(() => {
    void bar.start();
    return () => {
      bar.dispose();
    };
  }, [bar]);

  useEffect(() => {
    if (expanded) {
      void bar.refresh('expand');
    }
  }, [expanded, bar]);

  useEffect(() => {
    if (!expanded || !cache) {
      return;
    }
    void bar.loadTotals(cache.items.slice(0, MAX_TOTALS_IDS).map((task) => task.workItemId));
  }, [expanded, cache, bar]);

  useEffect(() => {
    if (expanded && tab === 'details' && focus) {
      void bar.loadDetails(focus.workItemId);
    }
  }, [expanded, tab, focus, bar]);

  const collapse = useCallback(() => {
    restoreBarFocus.current = true;
    void bar.setMode('signal');
  }, [bar]);

  useEffect(() => {
    if (expanded || !restoreBarFocus.current) {
      return;
    }
    restoreBarFocus.current = false;
    document.querySelector<HTMLButtonElement>('[aria-label^="AWA —"]')?.focus();
  }, [expanded]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && expanded) {
        event.preventDefault();
        collapse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded, collapse]);

  const switchKey = focus?.workItemId ?? null;

  useEffect(() => {
    if (expanded) {
      return;
    }
    const previous = lastShownTask.current;
    lastShownTask.current = switchKey;
    if (typeof previous !== 'number' || typeof switchKey !== 'number' || previous === switchKey) {
      return;
    }
    setSwapping(true);
    const timer = window.setTimeout(() => {
      setSwapping(false);
    }, SWAP_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [expanded, switchKey]);

  const toggleExpanded = useCallback(() => {
    void bar.setMode(expanded ? 'signal' : 'panel');
  }, [bar, expanded]);

  const togglePause = useCallback(() => {
    const paused = !(focus?.suspended ?? false);
    setPauseBusy(true);
    void bar.setPaused(paused).finally(() => {
      setPauseBusy(false);
    });
  }, [bar, focus?.suspended]);
  const openSettings = useCallback(() => {
    void bar.openSettings();
  }, [bar]);

  const selectTask = useCallback(
    async (workItemId: number) => {
      if (focus?.workItemId === workItemId) {
        return;
      }
      setBusyId(workItemId);
      setActionError(null);
      const result = await bar.selectTask(workItemId);
      if (result.ok) {
        setTab('details');
        void bar.loadDetails(workItemId);
      } else {
        setActionError(messageFor(result.error));
      }
      setBusyId(null);
    },
    [bar, focus?.workItemId],
  );

  const onWarningAction = useCallback(
    async (warning: WarningView) => {
      if (warning.action === 'none') {
        return;
      }
      setWarningBusyId(warning.id);
      setActionError(null);

      let result: IpcResult<unknown>;
      if (warning.action === 'retry') {
        result =
          warning.code === 'ADO_TRANSITION_PENDING'
            ? await bar.retryTransition()
            : await bar.refresh('manual');
      } else {
        result = await bar.openSettings();
      }

      if (!result.ok) {
        setActionError(messageFor(result.error));
      }
      setWarningBusyId(null);
    },
    [bar],
  );

  const openWorkItem = useCallback(
    async (workItemId: number): Promise<IpcResult<unknown>> => {
      const result = await bar.openWorkItem(workItemId);
      if (result.ok) {
        restoreBarFocus.current = true;
        await bar.setMode('signal');
      }
      return result;
    },
    [bar],
  );

  const retryDetails = useCallback(
    (workItemId: number) => {
      void bar.loadDetails(workItemId);
    },
    [bar],
  );

  if (snapshot.status === 'error' && snapshot.error) {
    return (
      <main className={styles.shell}>
        <div className={styles.failure}>
          <h1 className={styles.failureTitle}>Não foi possível carregar a barra</h1>
          <InlineError message={messageFor(snapshot.error)} />
          <Button variant="primary" onClick={() => window.location.reload()}>
            Recarregar
          </Button>
        </div>
      </main>
    );
  }

  const title = focus ? (focusedTask?.title ?? `#${focus.workItemId}`) : 'Nenhuma task em foco';
  const tone = focusedTask ? stateTone(focusedTask.category) : hasScope ? 'muted' : 'neutral';
  const bead = beadState(focus !== null, focus?.suspended ?? false, hasWarnings, tone);
  const signalLabel = focus
    ? `AWA — em foco, ${title}, ${formatDuration(focus.totalMs)}. Abrir painel`
    : `AWA — ${hasScope ? 'nenhuma task em foco' : 'sem conexão'}. Abrir painel`;

  return (
    <main
      className={styles.shell}
      data-expanded={expanded ? 'true' : undefined}
      data-anchor={state?.anchor ?? 'top'}
    >
      {expanded ? null : (
        <SignalBar
          bead={bead}
          expanded={expanded}
          loading={snapshot.status === 'loading'}
          swapping={swapping}
          label={signalLabel}
          onToggleExpanded={toggleExpanded}
        />
      )}

      {expanded ? (
        state ? (
          <ExpandedPanel
            state={state}
            focus={snapshot.focus}
            tasks={tasks}
            details={snapshot.details}
            totals={snapshot.totals}
            ticks={bar.ticks}
            tab={tab}
            onTogglePause={togglePause}
            pauseBusy={pauseBusy}
            visibleCount={visibleCount}
            busyId={busyId}
            warningBusyId={warningBusyId}
            actionError={actionError}
            onTab={(next) => {
              setTab(next);
              if (next === 'details' && focus) {
                void bar.loadDetails(focus.workItemId);
              }
            }}
            onShowMore={() => setPage({ key: cacheKey, count: visibleCount + PAGE_SIZE })}
            onSelect={(workItemId) => {
              void selectTask(workItemId);
            }}
            onCollapse={collapse}
            onOpenSettings={openSettings}
            onOpenWorkItem={openWorkItem}
            onRetryDetails={retryDetails}
            onWarningAction={(warning) => {
              void onWarningAction(warning);
            }}
          />
        ) : (
          <section className={styles.panel} aria-label="Carregando painel">
            <div className={styles.panelLoading}>
              <Spinner label="Carregando painel" />
              <span>Carregando…</span>
            </div>
          </section>
        )
      ) : null}
    </main>
  );
}

export function orderTasks(
  items: readonly WorkItemSummary[],
  focusedId: number | undefined,
): WorkItemSummary[] {
  if (focusedId === undefined) {
    return [...items];
  }
  const index = items.findIndex((item) => item.workItemId === focusedId);
  if (index <= 0) {
    return [...items];
  }
  const focused = items[index];
  if (!focused) {
    return [...items];
  }
  return [focused, ...items.slice(0, index), ...items.slice(index + 1)];
}

function beadState(
  hasFocus: boolean,
  suspended: boolean,
  hasWarnings: boolean,
  tone: ReturnType<typeof stateTone>,
): BeadState {
  if (hasWarnings) {
    return 'danger';
  }
  if (!hasFocus) {
    return 'idle';
  }
  if (suspended) {
    return 'paused';
  }
  return tone === 'success' ? 'done' : 'focus';
}
