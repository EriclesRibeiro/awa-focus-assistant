import type { FocusSnapshot } from '@shared/domain/focus';
import { useTick } from '../../shared/hooks/use-stores';
import type { TickStore } from '../../shared/stores/tick-store';
import { formatDuration } from '../../shared/format/duration';
import styles from '../styles/bar.module.css';

export function LiveTotal({
  sessionId,
  totalMs,
  ticks,
}: {
  sessionId: string | null;
  totalMs: number;
  ticks: TickStore;
}) {
  const tick = useTick(ticks);
  const value = sessionId && tick?.sessionId === sessionId ? tick.totalMs : totalMs;
  return <span className={styles.rowTotal}>{formatDuration(value)}</span>;
}

export function PanelTimer({ focus, ticks }: { focus: FocusSnapshot['focus']; ticks: TickStore }) {
  const tick = useTick(ticks);
  if (!focus) {
    return null;
  }
  const totalMs = tick?.sessionId === focus.sessionId ? tick.totalMs : (focus.totalMs ?? 0);
  const label = formatDuration(totalMs);

  return (
    <span className={styles.panelTimer} aria-label={`Tempo acumulado ${label}`}>
      {label}
    </span>
  );
}
