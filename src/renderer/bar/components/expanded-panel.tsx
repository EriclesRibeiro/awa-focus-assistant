import type { BarState, WarningView } from '@shared/contracts/bar';
import type { IpcResult } from '@shared/contracts/ipc';
import type { WorkItemSummary } from '@shared/domain/ado';
import type { FocusSnapshot } from '@shared/domain/focus';
import { Button } from '../../shared/components/button';
import { IconButton } from '../../shared/components/icon-button';
import { InlineError } from '../../shared/components/inline-error';
import type { DetailsEntry } from '../../shared/stores/bar-store';
import type { TickStore } from '../../shared/stores/tick-store';
import { TaskDetails } from './task-details';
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
  onShowMore: () => void;
  onSelect: (workItemId: number) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onOpenWorkItem: (workItemId: number) => Promise<IpcResult<unknown>>;
  onRetryDetails: (workItemId: number) => void;
  onWarningAction: (warning: WarningView) => void;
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
  onShowMore,
  onSelect,
  onRefresh,
  onOpenSettings,
  onOpenWorkItem,
  onRetryDetails,
  onWarningAction,
}: ExpandedPanelProps) {
  const focusView = focus?.focus ?? null;
  const focusedTask = focusView
    ? tasks.find((task) => task.workItemId === focusView.workItemId)
    : undefined;
  const entry = focusView ? details.get(focusView.workItemId) : undefined;

  return (
    <section id="awa-expanded-panel" className={styles.panel} aria-label="Painel da barra">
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

      <div className={styles.panelToolbar}>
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
        <IconButton label="Atualizar lista" onClick={onRefresh}>
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <path
              d="M20 12a8 8 0 1 1-2.3-5.7M20 4v6h-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </IconButton>
      </div>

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
            onShowMore={onShowMore}
            onSelect={onSelect}
            onOpenSettings={onOpenSettings}
          />
        ) : (
          <TaskDetails
            focus={focusView}
            task={focusedTask}
            entry={entry}
            onOpenWorkItem={onOpenWorkItem}
            onRetry={onRetryDetails}
          />
        )}
      </div>
    </section>
  );
}
