import type { FocusSnapshot } from '@shared/domain/focus';
import { IconButton } from '../../shared/components/icon-button';
import type { TickStore } from '../../shared/stores/tick-store';
import { connectionLabel } from '../../shared/format/state';
import type { StateTone } from '../../shared/format/state';
import type { ConnectionStatus } from '@shared/domain/ado';
import { StatusDot } from '../../shared/components/status-dot';
import { TimerText } from './timer-text';
import styles from '../styles/bar.module.css';

export interface CompactBarProps {
  title: string;
  meta: string;
  tone: StateTone;
  focus: FocusSnapshot['focus'];
  ticks: TickStore;
  connection: ConnectionStatus;
  hasWarnings: boolean;
  expanded: boolean;
  loading: boolean;
  onToggleExpanded: () => void;
  onOpenSettings: () => void;
}

export function CompactBar({
  title,
  meta,
  tone,
  focus,
  ticks,
  connection,
  hasWarnings,
  expanded,
  loading,
  onToggleExpanded,
  onOpenSettings,
}: CompactBarProps) {
  return (
    <header className={styles.compactBar} aria-label="AWA">
      <span className={styles.accent} data-tone={tone} aria-hidden="true" />
      <div className={styles.titleBlock}>
        <span className={styles.title} data-loading={loading ? 'true' : undefined} title={title}>
          {title}
        </span>
        <span className={styles.meta}>
          <StatusDot tone={tone} />
          <span className={styles.metaText} title={meta}>
            {meta}
          </span>
        </span>
      </div>

      <span className={styles.srOnly}>Conexão: {connectionLabel(connection)}</span>

      {hasWarnings ? (
        <svg
          className={styles.warningIcon}
          viewBox="0 0 24 24"
          width="18"
          height="18"
          role="img"
          aria-label="Há avisos"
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
      ) : null}

      {focus ? <TimerText focus={focus} ticks={ticks} /> : null}

      <IconButton label="Abrir configurações" className={styles.barIcon} onClick={onOpenSettings}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path
            d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </IconButton>

      <IconButton
        label={expanded ? 'Recolher painel' : 'Expandir painel'}
        aria-expanded={expanded}
        aria-controls="awa-expanded-panel"
        className={styles.barIcon}
        onClick={onToggleExpanded}
      >
        <svg
          className={styles.chevron}
          data-expanded={expanded ? 'true' : undefined}
          viewBox="0 0 24 24"
          width="16"
          height="16"
          aria-hidden="true"
        >
          <path
            d="m6 9 6 6 6-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </IconButton>
    </header>
  );
}
