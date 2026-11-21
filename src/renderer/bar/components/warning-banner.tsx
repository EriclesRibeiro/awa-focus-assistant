import type { WarningView } from '@shared/contracts/bar';
import { Button } from '../../shared/components/button';
import styles from '../styles/bar.module.css';

export function warningActionLabel(warning: WarningView): string | null {
  switch (warning.action) {
    case 'retry':
      return 'Tentar novamente';
    case 'renew-pat':
      return 'Renovar PAT';
    case 'reconnect':
      return 'Reconectar';
    case 'open-settings':
      return 'Abrir configurações';
    default:
      return null;
  }
}

export function WarningBanner({
  warning,
  busy,
  onAction,
}: {
  warning: WarningView;
  busy: boolean;
  onAction: (warning: WarningView) => void;
}) {
  const label = warningActionLabel(warning);

  return (
    <div
      className={styles.banner}
      data-severity={warning.severity}
      role={warning.severity === 'error' ? 'alert' : 'status'}
    >
      <svg
        className={styles.bannerIcon}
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
      <div className={styles.bannerText}>
        <span>{warning.message}</span>
        {warning.workItemId ? (
          <span className={styles.bannerMeta}>#{warning.workItemId}</span>
        ) : null}
      </div>
      {label ? (
        <Button
          variant="ghost"
          className={styles.bannerAction}
          disabled={busy}
          onClick={() => onAction(warning)}
        >
          {busy ? 'Aguarde…' : label}
        </Button>
      ) : null}
    </div>
  );
}
