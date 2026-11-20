import { useCallback, useEffect, useState } from 'react';
import type { IpcResult } from '@shared/contracts/ipc';
import type { SettingsState } from '@shared/contracts/settings';
import { InlineError } from '../../shared/components/inline-error';
import {
  acceleratorFromEvent,
  formatAccelerator,
  isModifierKey,
  validateAccelerator,
} from '../../shared/format/accelerator';
import { messageFor } from '../../shared/format/errors';
import { useCommand } from '../../shared/hooks/use-command';
import styles from '../styles/settings.module.css';

export function ShortcutRecorder({
  value,
  disabled,
  onSave,
}: {
  value: string | null;
  disabled: boolean;
  onSave: (accelerator: string) => Promise<IpcResult<SettingsState>>;
}) {
  const [recording, setRecording] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const command = useCommand(onSave);
  const pending = command.state.status === 'pending';

  const submit = useCallback(
    async (accelerator: string) => {
      setSaved(false);
      const result = await command.run(accelerator);
      if (result?.ok) {
        setRecording(false);
        setDraft(null);
        setSaved(true);
      }
    },
    [command],
  );

  useEffect(() => {
    if (!recording) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecording(false);
        setDraft(null);
        setRecordingError(null);
        return;
      }

      if (isModifierKey(event.key)) {
        setDraft('Aguardando tecla…');
        return;
      }

      const accelerator = acceleratorFromEvent(event);
      if (!accelerator || !validateAccelerator(accelerator)) {
        setDraft(accelerator ? formatAccelerator(accelerator) : null);
        setRecordingError('Atalho inválido. Use ao menos um modificador e uma tecla.');
        return;
      }

      setRecordingError(null);
      setDraft(formatAccelerator(accelerator));
      void submit(accelerator);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [recording, submit]);

  const label = pending
    ? 'Salvando…'
    : recording
      ? command.state.status === 'error'
        ? formatAccelerator(value)
        : (draft ?? 'Pressione a combinação…')
      : formatAccelerator(value);

  return (
    <div className={styles.shortcut}>
      <span className={styles.fieldLabel}>Atalho global</span>
      <div className={styles.shortcutRow}>
        <button
          type="button"
          className={styles.shortcutButton}
          aria-label="Atalho global"
          aria-pressed={recording}
          disabled={disabled || pending}
          onClick={() => {
            setRecording(true);
            setDraft(null);
            setSaved(false);
            setRecordingError(null);
            command.reset();
          }}
        >
          {label}
        </button>
        {recording ? (
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              setRecording(false);
              setDraft(null);
              setRecordingError(null);
            }}
          >
            Cancelar
          </button>
        ) : (
          <button
            type="button"
            className={styles.linkButton}
            disabled={disabled || pending}
            onClick={() => {
              setRecording(true);
              setDraft(null);
              setSaved(false);
              setRecordingError(null);
              command.reset();
            }}
          >
            Alterar
          </button>
        )}
      </div>
      <p className={styles.fieldHint}>
        Clique em Alterar e pressione a combinação. Esc cancela a gravação.
      </p>
      {recordingError ? <InlineError message={recordingError} /> : null}
      {command.state.status === 'error' ? (
        <InlineError message={messageFor(command.state.error)} />
      ) : null}
      {saved ? (
        <p className={styles.notice} role="status">
          Atalho salvo.
        </p>
      ) : null}
    </div>
  );
}
