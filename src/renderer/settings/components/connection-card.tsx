import { useState } from 'react';
import type { SettingsState } from '@shared/contracts/settings';
import { Button } from '../../shared/components/button';
import { StatusDot } from '../../shared/components/status-dot';
import { formatRelativeTime } from '../../shared/format/relative-time';
import { connectionLabel, connectionTone } from '../../shared/format/state';
import type { SettingsStore } from '../../shared/stores/settings-store';
import { ConnectionForm, type ConnectionMode } from './connection-form';
import { WarningsList } from './warnings-list';
import styles from '../styles/settings.module.css';

export type ConnectionViewMode = ConnectionMode | 'idle';

export interface ConnectionCardProps {
  state: SettingsState;
  store: SettingsStore;
  mode: ConnectionViewMode;
  onMode: (mode: ConnectionViewMode) => void;
}

export function ConnectionCard({ state, store, mode, onMode }: ConnectionCardProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const status = state.connection.status;
  const effectiveMode = mode === 'idle' && !state.scope ? 'connect' : mode;
  const formMode: ConnectionMode = effectiveMode === 'idle' ? 'connect' : effectiveMode;
  const connected = state.scope !== null;
  const visibleWarnings = state.warnings.filter((warning) => {
    const connectionNotice =
      warning.code === 'ADO_MISSING_SECRET' ||
      warning.code === 'ADO_NOT_CONNECTED' ||
      warning.code === 'ADO_OFFLINE';
    return !connectionNotice || (connected && state.connection.hasPat);
  });

  return (
    <section aria-label="Conexão">
      <WarningsList
        warnings={visibleWarnings}
        onRenew={() => onMode('renew')}
        onReconnect={() => onMode('connect')}
      />

      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      {effectiveMode === 'idle' && connected ? (
        <>
          <div className={styles.statusBox} data-tone={status}>
            <div className={styles.statusLine}>
              <StatusDot tone={status === 'offline' ? 'danger' : connectionTone(status)} />
              <span className={styles.statusTitle}>{connectionLabel(status)}</span>
            </div>
            <p className={styles.statusSubtitle}>
              {status === 'connected'
                ? `Última atualização ${formatRelativeTime(state.connection.lastRefreshAtUtc)}`
                : 'Revise a conexão para voltar a atualizar.'}
            </p>
          </div>

          <div className={styles.account}>
            <p className={styles.groupLabel}>Conta</p>
            <AccountField label="Organização" value={state.scope?.organization ?? '—'} />
            <AccountField label="Projeto" value={state.scope?.project ?? '—'} />
            <AccountField
              label="Personal Access Token"
              value={state.connection.hasPat ? 'Configurado' : 'Ausente'}
              valueTone={state.connection.hasPat ? 'success' : 'danger'}
            />
          </div>

          <div className={styles.actions}>
            <Button
              variant="secondary"
              className={styles.actionButton}
              onClick={() => onMode('renew')}
            >
              Renovar PAT
            </Button>
            <Button
              variant="ghost"
              className={styles.actionButton}
              onClick={() => onMode('change-project')}
            >
              Trocar projeto
            </Button>
          </div>

          <button
            type="button"
            className={styles.dangerLink}
            onClick={() => onMode('change-organization')}
          >
            Trocar organização
          </button>
          <p className={styles.note}>Trocar a organização remove o histórico local.</p>
        </>
      ) : (
        <ConnectionForm
          key={`${formMode}-${formKey}`}
          mode={formMode}
          scope={state.scope}
          store={store}
          canCancel
          onCancel={() => {
            setFormKey((value) => value + 1);
            onMode('idle');
            setNotice(null);
          }}
          onDone={(message) => {
            setNotice(message);
            onMode('idle');
          }}
        />
      )}
    </section>
  );
}

function AccountField({
  label,
  value,
  valueTone,
}: {
  label: string;
  value: string;
  valueTone?: 'success' | 'danger';
}) {
  return (
    <div className={styles.accountField}>
      <span className={styles.fieldLabel}>{label}</span>
      <span className={styles.accountValue} data-tone={valueTone}>
        {value}
      </span>
    </div>
  );
}
