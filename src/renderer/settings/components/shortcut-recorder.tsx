import { useEffect, useState } from 'react';
import { InlineError } from '../../shared/components/inline-error';
import {
  acceleratorFromEvent,
  formatAccelerator,
  isModifierKey,
  validateAccelerator,
} from '../../shared/format/accelerator';
import styles from '../styles/settings.module.css';

export function ShortcutRecorder({
  value,
  disabled = false,
  onChange,
}: {
  value: string | null;
  disabled?: boolean;
  onChange: (accelerator: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
        setError(null);
        return;
      }

      if (isModifierKey(event.key)) {
        setDraft('Aguardando tecla…');
        return;
      }

      const accelerator = acceleratorFromEvent(event);
      if (!accelerator || !validateAccelerator(accelerator)) {
        setDraft(accelerator ? formatAccelerator(accelerator) : null);
        setError('Atalho inválido. Use ao menos um modificador e uma tecla.');
        return;
      }

      setError(null);
      onChange(accelerator);
      setRecording(false);
      setDraft(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [recording, onChange]);

  const label = recording ? (draft ?? 'Pressione a combinação…') : formatAccelerator(value);

  return (
    <div className={styles.shortcut}>
      <button
        type="button"
        className={styles.shortcutField}
        aria-label="Atalho global"
        aria-pressed={recording}
        disabled={disabled}
        onClick={() => {
          setRecording(true);
          setDraft(null);
          setError(null);
        }}
      >
        {label}
      </button>
      <p className={styles.fieldHint}>Clique e pressione a combinação para trocar.</p>
      {error ? <InlineError message={error} /> : null}
    </div>
  );
}
