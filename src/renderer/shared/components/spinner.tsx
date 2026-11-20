import styles from './shared.module.css';

export function Spinner({ label = 'Carregando' }: { label?: string }) {
  return (
    <span className={styles.spinner} role="status" aria-label={label}>
      <span className={styles.spinnerDot} />
      <span className={styles.spinnerDot} />
      <span className={styles.spinnerDot} />
    </span>
  );
}
