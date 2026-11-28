import type { BarState, WarningView } from '@shared/contracts/bar';
import type { IpcResult } from '@shared/contracts/ipc';
import type { WorkItemSummary } from '@shared/domain/ado';
import type { FocusSnapshot } from '@shared/domain/focus';
import { Button } from '../../shared/components/button';
import { InlineError } from '../../shared/components/inline-error';
import { connectionLabel, connectionTone } from '../../shared/format/state';
import type { DetailsEntry } from '../../shared/stores/bar-store';
import type { TickStore } from '../../shared/stores/tick-store';
import { StatusDot } from '../../shared/components/status-dot';
import { TaskDetails } from './task-details';
import { PanelTimer } from './timer-text';
import { TaskList } from './task-list';
import { WarningBanner } from './warning-banner';
import styles from '../styles/bar.module.css';

export type PanelTab = 'tasks' | 'details';

export interface ExpandedPanelProps {
  state: BarState;
  focus: FocusSnapshot | null;
  tasks: readonly WorkItemSummary[];
  details: ReadonlyMap<number, DetailsEntry>;
  totals: ReadonlyMap<number, number>;
  ticks: TickStore;
  tab: PanelTab;
  visibleCount: number;
  busyId: number | null;
  warningBusyId: string | null;
  actionError: string | null;
  onTab: (tab: PanelTab) => void;
  onTogglePause: () => void;
  pauseBusy: boolean;
  onShowMore: () => void;
  onSelect: (workItemId: number) => void;
  onOpenSettings: () => void;
  onOpenWorkItem: (workItemId: number) => Promise<IpcResult<unknown>>;
  onRetryDetails: (workItemId: number) => void;
  onWarningAction: (warning: WarningView) => void;
  onCollapse: () => void;
}

export function ExpandedPanel({
  state,
  focus,
  tasks,
  details,
  totals,
  ticks,
  tab,
  visibleCount,
  busyId,
  warningBusyId,
  actionError,
  onTab,
  onTogglePause,
  pauseBusy,
  onShowMore,
  onSelect,
  onOpenSettings,
  onOpenWorkItem,
  onRetryDetails,
  onWarningAction,
  onCollapse,
}: ExpandedPanelProps) {
  const focusView = focus?.focus ?? null;
  const focusedTask = focusView
    ? tasks.find((task) => task.workItemId === focusView.workItemId)
    : undefined;
  const entry = focusView ? details.get(focusView.workItemId) : undefined;
  const headerTitle = focusView
    ? (focusedTask?.title ?? `#${focusView.workItemId}`)
    : 'Nenhuma task em foco';
  const stateLabel = focusView ? (focusView.suspended ? 'Pausado' : 'Em foco') : 'Sem foco';
  const headerBead =
    state.warnings.length > 0
      ? 'danger'
      : !focusView
        ? 'idle'
        : focusView.suspended
          ? 'paused'
          : 'focus';
  const connection = state.connection.status;
  const hideFocused =
    connection === 'expired' || connection === 'forbidden' || connection === 'missing-secret';

  return (
    <section id="awa-expanded-panel" className={styles.panel} aria-label="Painel da barra">
      <div className={styles.panelSurface} aria-hidden="true" />
      <header className={styles.panelHeader}>
        <span className={styles.headerBead} data-bead={headerBead} aria-hidden="true" />
        <div className={styles.headerText}>
          <span className={styles.stateLabel}>{stateLabel}</span>
          <h1 className={styles.panelTitle} title={headerTitle}>
            {headerTitle}
          </h1>
        </div>
        <PanelTimer focus={focusView} ticks={ticks} />
        {focusView ? (
          <button
            type="button"
            className={styles.pauseButton}
            aria-label={focusView.suspended ? 'Retomar sessão' : 'Pausar sessão'}
            aria-pressed={focusView.suspended}
            disabled={pauseBusy}
            onClick={onTogglePause}
          >
            {focusView.suspended ? (
              <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 4l12 8-12 8z" fill="currentColor" />
              </svg>
            ) : (
              <svg width="10" height="12" viewBox="0 0 9 11" aria-hidden="true">
                <rect x="0" y="0" width="3" height="11" rx="1" fill="currentColor" />
                <rect x="6" y="0" width="3" height="11" rx="1" fill="currentColor" />
              </svg>
            )}
          </button>
        ) : null}
        <button
          type="button"
          className={styles.closeButton}
          aria-label="Fechar painel"
          onClick={onCollapse}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="m6 6 12 12M18 6 6 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Painel">
        <Button
          variant="ghost"
          role="tab"
          aria-selected={tab === 'tasks'}
          className={styles.tab}
          data-active={tab === 'tasks' ? 'true' : undefined}
          onClick={() => onTab('tasks')}
        >
          Tasks
        </Button>
        <Button
          variant="ghost"
          role="tab"
          aria-selected={tab === 'details'}
          className={styles.tab}
          data-active={tab === 'details' ? 'true' : undefined}
          onClick={() => onTab('details')}
        >
          Detalhes
        </Button>
      </div>

      {state.warnings.length > 0 ? (
        <div className={styles.warnings}>
          {state.warnings.map((warning) => (
            <WarningBanner
              key={warning.id}
              warning={warning}
              busy={warningBusyId === warning.id}
              onAction={onWarningAction}
            />
          ))}
        </div>
      ) : null}

      {actionError ? <InlineError message={actionError} /> : null}

      <div
        className={styles.panelBody}
        role="tabpanel"
        aria-label={tab === 'tasks' ? 'Tasks' : 'Detalhes'}
      >
        {tab === 'tasks' ? (
          <TaskList
            tasks={tasks}
            focus={focusView}
            totals={totals}
            ticks={ticks}
            visibleCount={visibleCount}
            busyId={busyId}
            hasScope={state.scope !== null}
            hideFocused={hideFocused}
            onShowMore={onShowMore}
            onSelect={onSelect}
            onOpenSettings={onOpenSettings}
          />
        ) : (
          <TaskDetails
            focus={focusView}
            entry={entry}
            ticks={ticks}
            onOpenWorkItem={onOpenWorkItem}
            onRetry={onRetryDetails}
            onCollapse={onCollapse}
          />
        )}
      </div>

      {tab === 'tasks' ? (
        <footer className={styles.panelFooter}>
          <button
            type="button"
            className={styles.footerLink}
            disabled={!focusView}
            onClick={() => {
              if (focusView) {
                void onOpenWorkItem(focusView.workItemId);
              }
            }}
          >
            Abrir no Azure DevOps
          </button>
          <span className={styles.footerStatus}>
            <StatusDot tone={connection === 'offline' ? 'danger' : connectionTone(connection)} />
            <span>{connectionLabel(connection)}</span>
          </span>
        </footer>
      ) : null}
    </section>
  );
}
