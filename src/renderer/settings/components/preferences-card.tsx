import { useState } from 'react';
import type { SettingsState } from '@shared/contracts/settings';
import { Button } from '../../shared/components/button';
import { InlineError } from '../../shared/components/inline-error';
import { StatusDot } from '../../shared/components/status-dot';
import { newCommandId } from '../../shared/format/command-id';
import { messageFor } from '../../shared/format/errors';
import { formatRelativeTime } from '../../shared/format/relative-time';
import { connectionLabel, connectionTone } from '../../shared/format/state';
import { useCommand } from '../../shared/hooks/use-command';
import type { SettingsStore } from '../../shared/stores/settings-store';
import { ShortcutRecorder } from './shortcut-recorder';
import styles from '../styles/settings.module.css';

export function PreferencesCard({ state, store }: { state: SettingsState; store: SettingsStore }) {
  const [automation, setAutomation] = useState(state.config.automationEnabled);
  const [shortcut, setShortcut] = useState(state.config.globalShortcut);
  const [notice, setNotice] = useState<string | null>(null);

  const command = useCommand((input: Parameters<SettingsStore['save']>[0]) => store.save(input));
  const pending = command.state.status === 'pending';

  const resetDrafts = (): void => {
    setAutomation(state.config.automationEnabled);
    setShortcut(state.config.globalShortcut);
    setNotice(null);
  };

  const reset = (): void => {
    resetDrafts();
    command.reset();
  };

  const save = async (): Promise<void> => {
    setNotice(null);
    const result = await command.run({
      automationEnabled: automation,
      globalShortcut: shortcut,
      commandId: newCommandId(),
    });
    if (result?.ok) {
      setNotice('Preferências salvas.');
      return;
    }
    resetDrafts();
  };

  const status = state.connection.status;

  return (
    <section aria-label="Preferências">
      <div className={styles.preferenceBlock}>
        <p className={styles.groupLabel}>Automação</p>
        <div className={styles.preferenceRow}>
          <div>
            <p className={styles.preferenceTitle}>Mover para Em andamento ao fixar</p>
            <p className={styles.preferenceText}>A transição é feita uma vez, sem reverter.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={automation}
            aria-label="Automação ativa"
            className={styles.toggle}
            data-on={automation ? 'true' : undefined}
            disabled={pending}
            onClick={() => {
              setAutomation((value) => !value);
              setNotice(null);
            }}
          >
            <span className={styles.toggleKnob} />
          </button>
        </div>
      </div>

      <div className={styles.preferenceBlock}>
        <p className={styles.groupLabel}>Atalho global</p>
        <ShortcutRecorder
          value={shortcut}
          disabled={pending}
          onChange={(accelerator) => {
            setShortcut(accelerator);
            setNotice(null);
          }}
        />
      </div>

      <div className={styles.formActions}>
        <Button
          variant="ghost"
          className={`${styles.actionButton} ${styles.textButton}`}
          disabled={pending}
          onClick={reset}
        >
          Redefinir
        </Button>
        <Button
          variant="primary"
          className={styles.actionButton}
          disabled={pending}
          onClick={() => {
            void save();
          }}
        >
          {pending ? 'Salvando…' : 'Salvar preferências'}
        </Button>
      </div>

      {command.state.status === 'error' ? (
        <InlineError message={messageFor(command.state.error)} />
      ) : null}
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      <div className={styles.preferenceDivider} />

      <p className={styles.preferenceStatus}>
        <StatusDot tone={status === 'offline' ? 'danger' : connectionTone(status)} />
        <span>
          {connectionLabel(status)} · Última atualização{' '}
          {formatRelativeTime(state.connection.lastRefreshAtUtc)}
        </span>
      </p>
      <p className={styles.note}>As preferências são salvas neste dispositivo.</p>
    </section>
  );
}
