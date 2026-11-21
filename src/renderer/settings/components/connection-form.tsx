import { useState } from 'react';
import type { FormEvent } from 'react';
import type { IpcResult } from '@shared/contracts/ipc';
import type { SettingsState } from '@shared/contracts/settings';
import { Button } from '../../shared/components/button';
import { InlineError } from '../../shared/components/inline-error';
import { Modal } from '../../shared/components/modal';
import { messageFor } from '../../shared/format/errors';
import { newCommandId } from '../../shared/format/command-id';
import { useCommand } from '../../shared/hooks/use-command';
import type { SettingsStore } from '../../shared/stores/settings-store';
import styles from '../styles/settings.module.css';

export type ConnectionMode = 'connect' | 'renew' | 'change-project' | 'change-organization';

interface FormPayload {
  organization: string;
  project: string;
  pat: string;
}

interface FormErrors {
  organization?: string;
  project?: string;
  pat?: string;
}

export interface ConnectionFormProps {
  mode: ConnectionMode;
  scope: SettingsState['scope'];
  store: SettingsStore;
  canCancel: boolean;
  onDone: (message: string) => void;
  onCancel: () => void;
}

export function ConnectionForm({
  mode,
  scope,
  store,
  canCancel,
  onDone,
  onCancel,
}: ConnectionFormProps) {
  const [organization, setOrganization] = useState(scope?.organization ?? '');
  const [project, setProject] = useState(scope?.project ?? '');
  const [pat, setPat] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirm, setConfirm] = useState<FormPayload | null>(null);

  const command = useCommand(async (payload: FormPayload): Promise<IpcResult<SettingsState>> => {
    const commandId = newCommandId();
    if (mode === 'renew') {
      return store.renewPat({ pat: payload.pat, commandId });
    }
    if (mode === 'change-project') {
      return store.changeProject({ project: payload.project, commandId });
    }
    if (mode === 'change-organization') {
      return store.changeOrganization({
        organization: payload.organization,
        project: payload.project,
        pat: payload.pat,
        commandId,
      });
    }
    return store.connect({
      organization: payload.organization,
      project: payload.project,
      pat: payload.pat,
      commandId,
    });
  });

  const tokenPage = useCommand(() => store.openTokenPage());
  const pending = command.state.status === 'pending';

  const clearError = (field: keyof FormErrors): void => {
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
    command.reset();
  };

  const execute = async (payload: FormPayload): Promise<void> => {
    const result = await command.run(payload);
    if (!result?.ok) {
      return;
    }
    setPat('');
    setConfirm(null);
    onDone(doneMessage(mode));
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const payload: FormPayload = {
      organization: organization.trim(),
      project: project.trim(),
      pat,
    };
    const nextErrors = validate(mode, payload);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const first = firstInvalidField(nextErrors);
      if (first) {
        document.getElementById(first)?.focus();
      }
      return;
    }

    if (mode === 'change-project' || mode === 'change-organization') {
      setConfirm(payload);
      return;
    }

    void execute(payload);
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {mode !== 'renew' && mode !== 'change-project' ? (
        <Field
          id="connection-organization"
          label="Organização"
          value={organization}
          error={errors.organization}
          autoComplete="off"
          disabled={pending}
          onChange={(value) => {
            setOrganization(value);
            clearError('organization');
          }}
        />
      ) : null}

      {mode !== 'renew' ? (
        <Field
          id="connection-project"
          label="Projeto"
          value={project}
          error={errors.project}
          autoComplete="off"
          disabled={pending}
          onChange={(value) => {
            setProject(value);
            clearError('project');
          }}
        />
      ) : null}

      {mode !== 'change-project' ? (
        <Field
          id="connection-pat"
          label="Personal Access Token"
          type="password"
          value={pat}
          error={errors.pat}
          autoComplete="new-password"
          disabled={pending}
          hint="Armazenado com segurança neste dispositivo."
          hintIcon
          onChange={(value) => {
            setPat(value);
            clearError('pat');
          }}
        />
      ) : null}

      {command.state.status === 'error' ? (
        <InlineError message={messageFor(command.state.error)} />
      ) : null}
      {tokenPage.state.status === 'error' ? (
        <InlineError message={messageFor(tokenPage.state.error)} />
      ) : null}

      <div className={styles.formActions}>
        <Button type="submit" variant="primary" className={styles.actionButton} disabled={pending}>
          {pending ? 'Validando…' : submitLabel(mode)}
        </Button>
        {canCancel ? (
          <Button
            variant="ghost"
            className={`${styles.actionButton} ${styles.textButton}`}
            disabled={pending}
            onClick={onCancel}
          >
            Cancelar
          </Button>
        ) : null}
        {mode === 'renew' ? (
          <Button
            variant="ghost"
            disabled={pending || tokenPage.state.status === 'pending'}
            onClick={() => {
              void tokenPage.run();
            }}
          >
            Abrir página de tokens
          </Button>
        ) : null}
      </div>

      <p className={styles.formNote}>A validação acontece antes de salvar o PAT.</p>

      <Modal
        open={confirm !== null}
        title={mode === 'change-project' ? 'Alterar projeto?' : 'Trocar organização?'}
        confirmLabel={mode === 'change-project' ? 'Alterar projeto' : 'Trocar organização'}
        danger
        pending={pending}
        onCancel={() => {
          setConfirm(null);
        }}
        onConfirm={() => {
          if (confirm) {
            void execute(confirm);
          }
        }}
      >
        {mode === 'change-project' ? (
          <p>
            O foco atual será encerrado e o cache será limpo. O histórico de sessões é preservado.
          </p>
        ) : (
          <p>
            O foco e o cache serão limpos, o PAT atual será removido e um novo PAT será necessário
            para continuar.
          </p>
        )}
        {command.state.status === 'error' ? (
          <InlineError message={messageFor(command.state.error)} />
        ) : null}
      </Modal>
    </form>
  );
}

function Field({
  id,
  label,
  value,
  error,
  hint,
  hintIcon = false,
  type = 'text',
  autoComplete,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  hint?: string;
  hintIcon?: boolean;
  type?: 'text' | 'password';
  autoComplete: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className={styles.field} htmlFor={id}>
      <span className={styles.fieldLabel}>{label}</span>
      <input
        id={id}
        className={styles.input}
        type={type}
        value={value}
        autoComplete={autoComplete}
        spellCheck={false}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <span id={`${id}-hint`} className={styles.fieldHint}>
          {hintIcon ? (
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M7 10V8a5 5 0 0 1 10 0v2M5 10h14v10H5V10Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className={styles.fieldError} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function validate(mode: ConnectionMode, payload: FormPayload): FormErrors {
  const errors: FormErrors = {};

  if (mode === 'connect' || mode === 'change-organization') {
    if (payload.organization.length < 1 || payload.organization.length > 128) {
      errors.organization = 'Informe a organização (1–128 caracteres).';
    }
  }

  if (mode !== 'renew') {
    if (payload.project.length < 1 || payload.project.length > 256) {
      errors.project = 'Informe o projeto (1–256 caracteres).';
    }
  }

  if (mode !== 'change-project') {
    if (payload.pat.length < 1 || payload.pat.length > 512) {
      errors.pat = 'Informe o PAT (1–512 caracteres).';
    } else if (hasControlChars(payload.pat)) {
      errors.pat = 'O PAT contém caracteres inválidos.';
    }
  }

  return errors;
}

function hasControlChars(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  });
}

function firstInvalidField(errors: FormErrors): string | null {
  if (errors.organization) {
    return 'connection-organization';
  }
  if (errors.project) {
    return 'connection-project';
  }
  if (errors.pat) {
    return 'connection-pat';
  }
  return null;
}

function submitLabel(mode: ConnectionMode): string {
  switch (mode) {
    case 'connect':
      return 'Conectar';
    case 'renew':
      return 'Renovar PAT';
    case 'change-project':
      return 'Continuar';
    case 'change-organization':
      return 'Continuar';
  }
}

function doneMessage(mode: ConnectionMode): string {
  switch (mode) {
    case 'connect':
      return 'Conexão validada.';
    case 'renew':
      return 'PAT atualizado.';
    case 'change-project':
      return 'Projeto alterado.';
    case 'change-organization':
      return 'Organização alterada.';
  }
}
