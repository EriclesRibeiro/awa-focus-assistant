import type { StateTone } from '../format/state';
import styles from './shared.module.css';

export function StatusDot({ tone }: { tone: StateTone }) {
  return <span className={styles.statusDot} data-tone={tone} aria-hidden="true" />;
}
