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
  hideFocused?: boolean;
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
  hideFocused = false,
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

  const focusedTask =
    focus && !hideFocused ? tasks.find((task) => task.workItemId === focus.workItemId) : undefined;
  const others = tasks.filter((task) => task.workItemId !== focus?.workItemId);
  const maxOthers = Math.max(0, visibleCount - (focusedTask ? 1 : 0));
  const visibleOthers = others.slice(0, maxOthers);
  const remaining = others.length - visibleOthers.length;

  const totalFor = (task: WorkItemSummary): number =>
    task.workItemId === focus?.workItemId
      ? (focus?.totalMs ?? totals.get(task.workItemId) ?? 0)
      : (totals.get(task.workItemId) ?? 0);

  return (
    <div className={styles.listWrap}>
      {focusedTask ? (
        <section>
          <h2 className={styles.sectionLabel}>Em foco</h2>
          <ul className={styles.taskList} aria-label="Task em foco">
            <TaskRow
              task={focusedTask}
              focused
              totalMs={totalFor(focusedTask)}
              sessionId={focus?.sessionId ?? null}
              ticks={ticks}
              busy={busyId !== null}
              onSelect={onSelect}
            />
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className={styles.sectionLabel}>{focus ? 'Outras tasks' : 'Tasks'}</h2>
        <ul className={styles.taskList} aria-label="Tasks">
          {visibleOthers.map((task) => (
            <TaskRow
              key={task.workItemId}
              task={task}
              focused={false}
              totalMs={totalFor(task)}
              sessionId={focus?.sessionId ?? null}
              ticks={ticks}
              busy={busyId !== null}
              onSelect={onSelect}
            />
          ))}
        </ul>
        {remaining > 0 ? (
          <Button variant="ghost" onClick={onShowMore}>
            Mostrar mais ({remaining})
          </Button>
        ) : null}
      </section>
    </div>
  );
}
