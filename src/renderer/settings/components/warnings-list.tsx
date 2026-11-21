import type { WarningView } from '@shared/contracts/bar';
import styles from '../styles/settings.module.css';

export function WarningsList({
  warnings,
  onRenew,
  onReconnect,
}: {
  warnings: readonly WarningView[];
  onRenew: () => void;
  onReconnect: () => void;
}) {
  if (warnings.length === 0) {
    return null;
  }

  return (
    <div className={styles.warnings}>
      {warnings.map((warning) => (
        <div
          key={warning.id}
          className={styles.warningBanner}
          data-severity={warning.severity}
          role={warning.severity === 'error' ? 'alert' : 'status'}
        >
          <svg
            className={styles.warningIcon}
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
          >
            <path
              d="M12 3 22 21H2L12 3Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M12 9v5M12 17h.01"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          <span className={styles.warningMessage}>{warning.message}</span>
          {warning.action === 'renew-pat' ? (
            <button type="button" className={styles.warningAction} onClick={onRenew}>
              Renovar PAT
            </button>
          ) : null}
          {warning.action === 'reconnect' ? (
            <button type="button" className={styles.warningAction} onClick={onReconnect}>
              Reconectar
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
