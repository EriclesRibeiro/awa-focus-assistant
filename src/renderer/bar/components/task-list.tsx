import type { WorkItemSummary } from '@shared/domain/ado';
import type { FocusSnapshot } from '@shared/domain/focus';
import { Button } from '../../shared/components/button';
import type { TickStore } from '../../shared/stores/tick-store';
import { EmptyState } from './empty-state';
import { TaskRow } from './task-row';
import styles from '../styles/bar.module.css';

export interface TaskListProps {
  tasks: readonly WorkItemSummary[];
  focus: FocusSnapshot['focus'];
  totals: ReadonlyMap<number, number>;
  ticks: TickStore;
  visibleCount: number;
  busyId: number | null;
  hasScope: boolean;
  onShowMore: () => void;
  onSelect: (workItemId: number) => void;
  onOpenSettings: () => void;
}

export function TaskList({
  tasks,
  focus,
  totals,
  ticks,
  visibleCount,
  busyId,
  hasScope,
  onShowMore,
  onSelect,
  onOpenSettings,
}: TaskListProps) {
  if (tasks.length === 0) {
    return hasScope ? (
      <EmptyState
        title="Nenhuma task disponível"
        description="A lista está vazia. Atualize para buscar tasks em andamento."
      />
    ) : (
      <EmptyState
        title="Conecte-se para começar"
        description="Informe organização, projeto e PAT nas configurações."
        actionLabel="Abrir configurações"
        onAction={onOpenSettings}
      />
    );
  }

  const visible = tasks.slice(0, visibleCount);
  const remaining = tasks.length - visible.length;

  return (
    <div className={styles.listWrap}>
      <ul className={styles.taskList} aria-label="Tasks">
        {visible.map((task) => {
          const focused = focus?.workItemId === task.workItemId;
          const totalMs = focused
            ? (focus?.totalMs ?? totals.get(task.workItemId) ?? 0)
            : (totals.get(task.workItemId) ?? 0);

          return (
            <TaskRow
              key={task.workItemId}
              task={task}
              focused={focused}
              totalMs={totalMs}
              sessionId={focus?.sessionId ?? null}
              ticks={ticks}
              busy={busyId !== null}
              onSelect={onSelect}
            />
          );
        })}
      </ul>
      {remaining > 0 ? (
        <Button variant="ghost" onClick={onShowMore}>
          Mostrar mais ({remaining})
        </Button>
      ) : null}
    </div>
  );
}
