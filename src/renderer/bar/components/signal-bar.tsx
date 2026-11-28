import { useEffect, useRef, useState } from 'react';
import styles from '../styles/bar.module.css';

export type BeadState = 'focus' | 'paused' | 'done' | 'danger' | 'idle';

const SWAP_MS = 420;

export interface SignalBarProps {
  bead: BeadState;
  expanded: boolean;
  loading: boolean;
  /** Identidade da task em foco; a troca dispara a animação de trilha. */
  taskKey: number | null;
  /** Nome acessível completo: o sinal não mostra texto. */
  label: string;
  onToggleExpanded: () => void;
}

export function SignalBar({
  bead,
  expanded,
  loading,
  taskKey,
  label,
  onToggleExpanded,
}: SignalBarProps) {
  const [swapping, setSwapping] = useState(false);
  const previousTask = useRef<number | null | undefined>(undefined);

  useEffect(() => {
    const previous = previousTask.current;
    previousTask.current = taskKey;
    // Só anima quando havia uma task antes e ela mudou: restaurar sessão no boot não é troca.
    if (typeof previous !== 'number' || typeof taskKey !== 'number' || previous === taskKey) {
      return;
    }
    setSwapping(true);
    const timer = window.setTimeout(() => {
      setSwapping(false);
    }, SWAP_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [taskKey]);

  return (
    <button
      type="button"
      className={styles.signal}
      data-bead={bead}
      data-loading={loading ? 'true' : undefined}
      data-swap={swapping ? 'true' : undefined}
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
