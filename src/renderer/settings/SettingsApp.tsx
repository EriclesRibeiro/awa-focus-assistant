import { useEffect, useMemo, useState } from 'react';
import { Button } from '../shared/components/button';
import { InlineError } from '../shared/components/inline-error';
import { Spinner } from '../shared/components/spinner';
import { messageFor } from '../shared/format/errors';
import { useSettingsStore } from '../shared/hooks/use-stores';
import { SettingsStore } from '../shared/stores/settings-store';
import { AboutCard } from './components/about-card';
import { ConnectionCard, type ConnectionViewMode } from './components/connection-card';
import { PreferencesCard } from './components/preferences-card';
import { WarningsList } from './components/warnings-list';
import styles from './styles/settings.module.css';

let defaultStore: SettingsStore | null = null;

function getDefaultStore(): SettingsStore {
  defaultStore ??= new SettingsStore(window.awa.settings);
  return defaultStore;
}

export function SettingsApp({ store }: { store?: SettingsStore }) {
  const settings = useMemo(() => store ?? getDefaultStore(), [store]);
  const snapshot = useSettingsStore(settings);
  const [connectionMode, setConnectionMode] = useState<ConnectionViewMode | null>(null);

  useEffect(() => {
    void settings.start();
    return () => {
      settings.dispose();
    };
  }, [settings]);

  if (snapshot.status === 'error' && snapshot.error) {
    return (
      <main className={styles.settings}>
        <div className={styles.failure}>
          <h1 className={styles.title}>Não foi possível carregar Settings</h1>
          <InlineError message={messageFor(snapshot.error)} />
          <Button variant="primary" onClick={() => window.location.reload()}>
            Recarregar
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.settings}>
      <header className={styles.header}>
        <p className={styles.brand}>AWA</p>
        <h1 className={styles.title}>Configurações</h1>
        <p className={styles.subtitle}>Conexão com o Azure DevOps, automação e atalho global.</p>
      </header>

      {snapshot.state ? (
        <div className={styles.cards}>
          <ConnectionCard
            state={snapshot.state}
            store={settings}
            mode={connectionMode ?? (snapshot.state.scope ? 'idle' : 'connect')}
            onMode={setConnectionMode}
          />
          <PreferencesCard state={snapshot.state} store={settings} />
          <WarningsList
            warnings={snapshot.state.warnings}
            onRenew={() => setConnectionMode('renew')}
            onReconnect={() => setConnectionMode('connect')}
          />
          <AboutCard />
        </div>
      ) : (
        <div className={styles.loading}>
          <Spinner label="Carregando configurações" />
          <span>Carregando configurações…</span>
        </div>
      )}
    </main>
  );
}
