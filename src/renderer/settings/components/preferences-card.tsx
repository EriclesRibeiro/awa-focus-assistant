import { useState } from 'react';
import type { SettingsState } from '@shared/contracts/settings';
import type { BarAnchor } from '@shared/domain/window';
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

const ANCHORS: ReadonlyArray<{ value: BarAnchor; label: string }> = [
  { value: 'top', label: 'Topo' },
  { value: 'left', label: 'Esquerda' },
  { value: 'right', label: 'Direita' },
];

export function PreferencesCard({ state, store }: { state: SettingsState; store: SettingsStore }) {
  const [automation, setAutomation] = useState(state.config.automationEnabled);
  const [shortcut, setShortcut] = useState(state.config.globalShortcut);
  const [anchor, setAnchor] = useState<BarAnchor>(state.config.barAnchor);
  const [notice, setNotice] = useState<string | null>(null);

  const command = useCommand((input: Parameters<SettingsStore['save']>[0]) => store.save(input));
  const pending = command.state.status === 'pending';

  const resetDrafts = (): void => {
    setAutomation(state.config.automationEnabled);
    setShortcut(state.config.globalShortcut);
    setAnchor(state.config.barAnchor);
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
      barAnchor: anchor,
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

      <div className={styles.preferenceBlock}>
        <p className={styles.groupLabel}>Posição da barra</p>
        <div className={styles.anchorTiles} role="group" aria-label="Posição da barra">
          {ANCHORS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={styles.anchorTile}
              data-selected={anchor === option.value ? 'true' : undefined}
              aria-pressed={anchor === option.value}
              disabled={pending}
              onClick={() => {
                setAnchor(option.value);
                setNotice(null);
              }}
            >
              <svg width="42" height="28" viewBox="0 0 42 28" fill="none" aria-hidden="true">
                <rect
                  x="0.5"
                  y="0.5"
                  width="41"
                  height="27"
                  rx="4"
                  fill="#0d1319"
                  stroke={anchor === option.value ? '#2f5f7f' : '#33414f'}
                />
                {option.value === 'top' ? (
                  <rect x="15" y="1" width="12" height="4" rx="1" fill="#f2c36b" />
                ) : null}
                {option.value === 'left' ? (
                  <rect x="1" y="10" width="4" height="8" rx="1" fill="#f2c36b" />
                ) : null}
                {option.value === 'right' ? (
                  <rect x="37" y="10" width="4" height="8" rx="1" fill="#f2c36b" />
                ) : null}
              </svg>
              {option.label}
            </button>
          ))}
        </div>
        <p className={styles.note}>Na direita a barra pode encostar no scrollbar.</p>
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
