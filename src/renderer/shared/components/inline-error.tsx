import styles from './shared.module.css';

export function InlineError({ message }: { message: string }) {
  return (
    <p className={styles.inlineError} role="alert">
      {message}
    </p>
  );
}
