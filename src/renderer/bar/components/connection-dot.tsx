import type { ConnectionStatus } from '@shared/domain/ado';
import { connectionLabel, connectionTone } from '../../shared/format/state';
import styles from '../styles/bar.module.css';

export function ConnectionDot({ status }: { status: ConnectionStatus }) {
  const label = connectionLabel(status);
  return (
    <span
      className={styles.connectionDot}
      data-tone={connectionTone(status)}
      role="img"
      aria-label={`Conexão: ${label}`}
      title={label}
    />
  );
}
