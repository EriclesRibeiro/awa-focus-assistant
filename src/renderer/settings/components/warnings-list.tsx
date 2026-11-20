import type { WarningView } from '@shared/contracts/bar';
import { Button } from '../../shared/components/button';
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
  return (
    <section className={styles.card} aria-labelledby="settings-warnings-title">
      <header className={styles.cardHeader}>
        <div>
          <p className={styles.eyebrow}>Avisos</p>
          <h2 id="settings-warnings-title" className={styles.cardTitle}>
            Pendências
          </h2>
        </div>
      </header>

      {warnings.length === 0 ? (
        <p className={styles.cardText}>Nenhum aviso no momento.</p>
      ) : (
        <ul className={styles.warningList}>
          {warnings.map((warning) => (
            <li
              key={warning.id}
              className={styles.warningItem}
              data-severity={warning.severity}
              role={warning.severity === 'error' ? 'alert' : undefined}
            >
              <div>
                <p className={styles.warningMessage}>{warning.message}</p>
                {warning.workItemId ? (
                  <p className={styles.warningMeta}>#{warning.workItemId}</p>
                ) : null}
              </div>
              {warning.action === 'renew-pat' ? (
                <Button variant="ghost" onClick={onRenew}>
                  Renovar PAT
                </Button>
              ) : null}
              {warning.action === 'reconnect' ? (
                <Button variant="ghost" onClick={onReconnect}>
                  Reconectar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
