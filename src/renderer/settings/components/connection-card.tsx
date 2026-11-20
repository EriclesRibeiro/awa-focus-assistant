import { useState } from 'react';
import type { SettingsState } from '@shared/contracts/settings';
import { Badge } from '../../shared/components/badge';
import { Button } from '../../shared/components/button';
import { connectionLabel, connectionTone } from '../../shared/format/state';
import type { SettingsStore } from '../../shared/stores/settings-store';
import { ConnectionForm, type ConnectionMode } from './connection-form';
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
  const status = state.connection.status;
  const canCancel = state.scope !== null;
  const effectiveMode = mode === 'idle' && !state.scope ? 'connect' : mode;

  return (
    <section className={styles.card} aria-labelledby="settings-connection-title">
      <header className={styles.cardHeader}>
        <div>
          <p className={styles.eyebrow}>Conexão</p>
          <h2 id="settings-connection-title" className={styles.cardTitle}>
            Azure DevOps
          </h2>
        </div>
        <Badge tone={connectionTone(status)}>{connectionLabel(status)}</Badge>
      </header>

      {state.scope ? (
        <dl className={styles.facts}>
          <div className={styles.fact}>
            <dt>Organização</dt>
            <dd>{state.scope.organization}</dd>
          </div>
          <div className={styles.fact}>
            <dt>Projeto</dt>
            <dd>{state.scope.project}</dd>
          </div>
          <div className={styles.fact}>
            <dt>PAT</dt>
            <dd>{state.connection.hasPat ? 'Salvo no Credential Manager' : 'Ausente'}</dd>
          </div>
        </dl>
      ) : (
        <p className={styles.cardText}>
          Nenhuma organização conectada. Informe os dados abaixo para começar.
        </p>
      )}

      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      {effectiveMode === 'idle' ? (
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => onMode('renew')}>
            Renovar PAT
          </Button>
          <Button variant="ghost" onClick={() => onMode('change-project')}>
            Alterar projeto
          </Button>
          <Button variant="ghost" onClick={() => onMode('change-organization')}>
            Trocar organização
          </Button>
        </div>
      ) : (
        <ConnectionForm
          key={effectiveMode}
          mode={effectiveMode}
          scope={state.scope}
          store={store}
          canCancel={canCancel}
          onCancel={() => {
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
