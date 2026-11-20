import { useCallback, useState } from 'react';
import type { SettingsState } from '@shared/contracts/settings';
import { InlineError } from '../../shared/components/inline-error';
import { messageFor } from '../../shared/format/errors';
import { newCommandId } from '../../shared/format/command-id';
import { useCommand } from '../../shared/hooks/use-command';
import type { SettingsStore } from '../../shared/stores/settings-store';
import { ShortcutRecorder } from './shortcut-recorder';
import styles from '../styles/settings.module.css';

export function PreferencesCard({ state, store }: { state: SettingsState; store: SettingsStore }) {
  const [automation, setAutomation] = useState(state.config.automationEnabled);
  const [notice, setNotice] = useState<string | null>(null);

  const automationCommand = useCommand(async (enabled: boolean) =>
    store.save({
      automationEnabled: enabled,
      commandId: newCommandId(),
    }),
  );

  const toggleAutomation = async (): Promise<void> => {
    const next = !automation;
    setAutomation(next);
    setNotice(null);
    const result = await automationCommand.run(next);
    if (!result?.ok) {
      setAutomation(state.config.automationEnabled);
      return;
    }
    setNotice('Preferências salvas.');
  };

  const saveShortcut = useCallback(
    (accelerator: string) =>
      store.save({
        globalShortcut: accelerator,
        commandId: newCommandId(),
      }),
    [store],
  );

  return (
    <section className={styles.card} aria-labelledby="settings-preferences-title">
      <header className={styles.cardHeader}>
        <div>
          <p className={styles.eyebrow}>Preferências</p>
          <h2 id="settings-preferences-title" className={styles.cardTitle}>
            Foco e atalho
          </h2>
        </div>
      </header>

      <div className={styles.preferenceRow}>
        <div>
          <p className={styles.preferenceTitle}>Automação ativa</p>
          <p className={styles.preferenceText}>
            Move a task para “Em andamento” ao iniciar o foco.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={automation}
          aria-label="Automação ativa"
          className={styles.toggle}
          data-on={automation ? 'true' : undefined}
          disabled={automationCommand.state.status === 'pending'}
          onClick={() => {
            void toggleAutomation();
          }}
        >
          <span className={styles.toggleKnob} />
        </button>
      </div>

      <ShortcutRecorder
        value={state.config.globalShortcut}
        disabled={automationCommand.state.status === 'pending'}
        onSave={saveShortcut}
      />

      {automationCommand.state.status === 'error' ? (
        <InlineError message={messageFor(automationCommand.state.error)} />
      ) : null}
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
