import styles from '../styles/bar.module.css';

export type BeadState = 'focus' | 'paused' | 'done' | 'danger' | 'idle';

export interface SignalBarProps {
  bead: BeadState;
  expanded: boolean;
  loading: boolean;
  /** Nome acessível completo: o sinal não mostra texto. */
  label: string;
  onToggleExpanded: () => void;
}

export function SignalBar({ bead, expanded, loading, label, onToggleExpanded }: SignalBarProps) {
  return (
    <button
      type="button"
      className={styles.signal}
      data-bead={bead}
      data-loading={loading ? 'true' : undefined}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls="awa-expanded-panel"
      onClick={onToggleExpanded}
    >
      <span className={styles.bead} aria-hidden="true" />
      <span className={styles.thread} aria-hidden="true" />
    </button>
  );
}
