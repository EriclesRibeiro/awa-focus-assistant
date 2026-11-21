import type { StateTone } from '../../shared/format/state';
import styles from '../styles/bar.module.css';

export function StatusDot({ tone }: { tone: StateTone }) {
  return <span className={styles.statusDot} data-tone={tone} aria-hidden="true" />;
}
