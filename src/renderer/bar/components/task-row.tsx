import type { WorkItemSummary } from '@shared/domain/ado';
import { formatDuration } from '../../shared/format/duration';
import { stateTone } from '../../shared/format/state';
import type { TickStore } from '../../shared/stores/tick-store';
import { LiveTotal } from './timer-text';
import styles from '../styles/bar.module.css';

export interface TaskRowProps {
  task: WorkItemSummary;
  focused: boolean;
  totalMs: number;
  sessionId: string | null;
  ticks: TickStore;
  busy: boolean;
  onSelect: (workItemId: number) => void;
}

export function TaskRow({
  task,
  focused,
  totalMs,
  sessionId,
  ticks,
  busy,
  onSelect,
}: TaskRowProps) {
  return (
    <li>
      <button
        type="button"
        className={styles.taskRow}
        data-focused={focused ? 'true' : undefined}
        data-tone={stateTone(task.category)}
        aria-current={focused ? 'true' : undefined}
        disabled={busy}
        onClick={() => onSelect(task.workItemId)}
      >
        <span className={styles.rowAccent} aria-hidden="true" />
        <span className={styles.rowDot} data-tone={stateTone(task.category)} aria-hidden="true" />
        <span className={styles.rowText}>
          <span className={styles.rowTitle} title={task.title}>
            {task.title}
          </span>
          <span className={styles.rowMeta}>
            #{task.workItemId} · {task.state}
          </span>
        </span>
        {focused ? (
          <LiveTotal sessionId={sessionId} totalMs={totalMs} ticks={ticks} />
        ) : (
          <span className={styles.rowTotal}>{formatDuration(totalMs)}</span>
        )}
      </button>
    </li>
  );
}
