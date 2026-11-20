import type { ReactNode } from 'react';
import type { StateTone } from '../format/state';
import styles from './shared.module.css';

export function Badge({ tone = 'neutral', children }: { tone?: StateTone; children: ReactNode }) {
  return (
    <span className={styles.badge} data-tone={tone}>
      {children}
    </span>
  );
}
