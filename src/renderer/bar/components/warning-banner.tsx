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
