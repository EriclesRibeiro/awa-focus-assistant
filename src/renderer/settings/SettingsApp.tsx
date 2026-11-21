import { useEffect, useMemo, useState } from 'react';
import { Button } from '../shared/components/button';
import { InlineError } from '../shared/components/inline-error';
import { Spinner } from '../shared/components/spinner';
import { messageFor } from '../shared/format/errors';
import { useSettingsStore } from '../shared/hooks/use-stores';
import { SettingsStore } from '../shared/stores/settings-store';
import { ConnectionCard, type ConnectionViewMode } from './components/connection-card';
import { PreferencesCard } from './components/preferences-card';
import { SettingsFooter } from './components/settings-footer';
import styles from './styles/settings.module.css';

type SettingsTab = 'connection' | 'preferences';

let defaultStore: SettingsStore | null = null;

function getDefaultStore(): SettingsStore {
  defaultStore ??= new SettingsStore(window.awa.settings);
  return defaultStore;
}

export function SettingsApp({ store }: { store?: SettingsStore }) {
  const settings = useMemo(() => store ?? getDefaultStore(), [store]);
  const snapshot = useSettingsStore(settings);
  const [tab, setTab] = useState<SettingsTab>('connection');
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
        <div className={styles.surface}>
          <div className={styles.failure}>
            <h1 className={styles.title}>Não foi possível carregar Settings</h1>
            <InlineError message={messageFor(snapshot.error)} />
            <Button variant="primary" onClick={() => window.location.reload()}>
              Recarregar
            </Button>
          </div>
        </div>
      </main>
    );
  }

  const state = snapshot.state;
  const mode = connectionMode ?? (state?.scope ? 'idle' : 'connect');

  return (
    <main className={styles.settings}>
      <div className={styles.surface}>
        <header className={styles.header}>
          <h1 className={styles.title}>Configurações</h1>
          <button
            type="button"
            className={styles.closeButton}
            aria-label="Fechar configurações"
            onClick={() => window.close()}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="m6 6 12 12M18 6 6 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Configurações">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'connection'}
            className={styles.tab}
            data-active={tab === 'connection' ? 'true' : undefined}
            onClick={() => setTab('connection')}
          >
            Conexão
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preferences'}
            className={styles.tab}
            data-active={tab === 'preferences' ? 'true' : undefined}
            onClick={() => setTab('preferences')}
          >
            Preferências
          </button>
        </div>

        <div className={styles.content}>
          {state ? (
            tab === 'connection' ? (
              <ConnectionCard
                state={state}
                store={settings}
                mode={mode}
                onMode={setConnectionMode}
              />
            ) : (
              <PreferencesCard state={state} store={settings} />
            )
          ) : (
            <div className={styles.loading}>
              <Spinner label="Carregando configurações" />
              <span>Carregando configurações…</span>
            </div>
          )}
        </div>

        {state ? <SettingsFooter state={state} /> : null}
      </div>
    </main>
  );
}
