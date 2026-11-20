import type { FocusSnapshot } from '@shared/domain/focus';
import { IconButton } from '../../shared/components/icon-button';
import type { TickStore } from '../../shared/stores/tick-store';
import { connectionLabel } from '../../shared/format/state';
import type { ConnectionStatus } from '@shared/domain/ado';
import { ConnectionDot } from './connection-dot';
import { TimerText } from './timer-text';
import styles from '../styles/bar.module.css';

export interface CompactBarProps {
  title: string;
  meta: string;
  tone: 'neutral' | 'accent' | 'warning' | 'success' | 'danger' | 'muted';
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
        <span className={styles.meta} title={meta}>
          {meta}
        </span>
      </div>

      {hasWarnings ? (
        <span className={styles.warningDot} role="img" aria-label="Há avisos" title="Há avisos" />
      ) : null}

      <TimerText focus={focus} ticks={ticks} />

      <span className={styles.connection}>
        <ConnectionDot status={connection} />
        <span className={styles.srOnly}>{connectionLabel(connection)}</span>
      </span>

      <IconButton label="Abrir configurações" onClick={onOpenSettings}>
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
