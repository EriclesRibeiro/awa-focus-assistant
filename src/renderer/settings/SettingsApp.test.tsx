import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SettingsState } from '@shared/contracts/settings';
import { createFakeAwa, createSettingsState, type FakeAwa } from '../../../tests/helpers/fake-awa';
import { SettingsStore } from '../shared/stores/settings-store';
import { SettingsApp } from './SettingsApp';

function renderSettings(fake: FakeAwa) {
  window.awa = fake.api;
  const store = new SettingsStore(fake.api.settings);
  const view = render(<SettingsApp store={store} />);
  return { ...view, store };
}

function withoutScope(overrides: Partial<SettingsState> = {}): SettingsState {
  return createSettingsState({
    scope: null,
    connection: {
      status: 'disconnected',
      lastRefreshAtUtc: null,
      nextRefreshAllowedAtUtc: null,
      hasPat: false,
    },
    ...overrides,
  });
}

afterEach(cleanup);

describe('SettingsApp', () => {
  it('renders the connected scope, PAT state and app info', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);

    expect(await screen.findByText('Contoso')).toBeTruthy();
    expect(screen.getByText('Portal')).toBeTruthy();
    expect(screen.getByText('Conectado')).toBeTruthy();
    expect(screen.getByText('Salvo no Credential Manager')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('0.1.0')).toBeTruthy();
    });
    expect(screen.getByText('win32')).toBeTruthy();
  });

  it('connects with organization, project and PAT, then clears the PAT', async () => {
    const fake = createFakeAwa({ settingsState: withoutScope() });
    renderSettings(fake);

    fireEvent.change(await screen.findByLabelText(/Organização/), {
      target: { value: 'Contoso' },
    });
    fireEvent.change(screen.getByLabelText(/Projeto/), {
      target: { value: 'Portal' },
    });
    fireEvent.change(screen.getByLabelText(/Personal Access Token/), {
      target: { value: 'transient-pat' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }));

    await waitFor(() => {
      expect(fake.settingsConnect).toHaveBeenCalledWith(
        expect.objectContaining({
          organization: 'Contoso',
          project: 'Portal',
          pat: 'transient-pat',
        }),
      );
    });
    expect(await screen.findByText('Conexão validada.')).toBeTruthy();
    expect(screen.queryByLabelText(/Personal Access Token/)).toBeNull();
  });

  it('keeps the PAT and maps an unauthorized error', async () => {
    const fake = createFakeAwa({ settingsState: withoutScope() });
    fake.settingsConnect.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'ADO_UNAUTHORIZED',
        message: 'unauthorized',
        retryable: false,
      },
    });
    renderSettings(fake);

    fireEvent.change(await screen.findByLabelText(/Organização/), {
      target: { value: 'Contoso' },
    });
    fireEvent.change(screen.getByLabelText(/Projeto/), {
      target: { value: 'Portal' },
    });
    const pat = screen.getByLabelText<HTMLInputElement>(/Personal Access Token/);
    fireEvent.change(pat, { target: { value: 'bad-pat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }));

    expect(await screen.findByText('PAT inválido ou expirado.')).toBeTruthy();
    expect(pat.value).toBe('bad-pat');
  });

  it('renews the PAT without pre-filling the field', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Salvo no Credential Manager');

    fireEvent.click(screen.getByRole('button', { name: 'Renovar PAT' }));

    const pat = await screen.findByLabelText<HTMLInputElement>(/Personal Access Token/);
    expect(pat.value).toBe('');
    fireEvent.change(pat, { target: { value: 'new-pat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Renovar PAT' }));

    await waitFor(() => {
      expect(fake.settingsRenewPat).toHaveBeenCalledWith(
        expect.objectContaining({ pat: 'new-pat' }),
      );
    });
    expect(await screen.findByText('PAT atualizado.')).toBeTruthy();
  });

  it('confirms a project change before calling the main process', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Portal');

    fireEvent.click(screen.getByRole('button', { name: 'Alterar projeto' }));
    fireEvent.change(await screen.findByLabelText(/Projeto/), {
      target: { value: 'Novo Projeto' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(fake.changeProject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Alterar projeto' }));

    await waitFor(() => {
      expect(fake.changeProject).toHaveBeenCalledWith(
        expect.objectContaining({ project: 'Novo Projeto' }),
      );
    });
    expect(await screen.findByText('Projeto alterado.')).toBeTruthy();
  });

  it('confirms an organization change with a new PAT', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');

    fireEvent.click(screen.getByRole('button', { name: 'Trocar organização' }));
    fireEvent.change(await screen.findByLabelText(/Organização/), {
      target: { value: 'Outra' },
    });
    fireEvent.change(screen.getByLabelText(/Projeto/), {
      target: { value: 'Outro Projeto' },
    });
    fireEvent.change(screen.getByLabelText(/Personal Access Token/), {
      target: { value: 'new-pat' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('PAT atual será removido');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar organização' }));

    await waitFor(() => {
      expect(fake.changeOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          organization: 'Outra',
          project: 'Outro Projeto',
          pat: 'new-pat',
        }),
      );
    });
    expect(await screen.findByText('Organização alterada.')).toBeTruthy();
  });

  it('cancels a confirmation dialog with Escape', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Portal');

    fireEvent.click(screen.getByRole('button', { name: 'Alterar projeto' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(fake.changeProject).not.toHaveBeenCalled();
  });

  it('saves the automation preference', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    const toggle = await screen.findByRole('switch', {
      name: 'Automação ativa',
    });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(fake.settingsSave).toHaveBeenCalledWith(
        expect.objectContaining({ automationEnabled: false }),
      );
    });
    await waitFor(() => {
      expect(toggle.getAttribute('aria-checked')).toBe('false');
    });
  });

  it('reverts the automation toggle when the store rejects the change', async () => {
    const fake = createFakeAwa();
    fake.settingsSave.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'STORE_READ_ONLY',
        message: 'read-only',
        retryable: false,
      },
    });
    renderSettings(fake);
    const toggle = await screen.findByRole('switch', {
      name: 'Automação ativa',
    });

    fireEvent.click(toggle);

    expect(await screen.findByText('Não foi possível gravar a configuração.')).toBeTruthy();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('shows an app info error in the About card', async () => {
    const fake = createFakeAwa();
    fake.getInfo.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'IPC_INTERNAL',
        message: 'info failed',
        retryable: false,
      },
    });
    renderSettings(fake);

    expect(await screen.findByText('info failed')).toBeTruthy();
  });

  it('records, validates and saves a shortcut', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Salvo no Credential Manager');

    fireEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    fireEvent.keyDown(window, {
      key: 'F2',
      ctrlKey: true,
      shiftKey: true,
    });

    await waitFor(() => {
      expect(fake.settingsSave).toHaveBeenCalledWith(
        expect.objectContaining({ globalShortcut: 'CommandOrControl+Shift+F2' }),
      );
    });
    expect(await screen.findByText('Ctrl + Shift + F2')).toBeTruthy();
  });

  it('keeps the previous shortcut when the new one is taken', async () => {
    const fake = createFakeAwa();
    fake.settingsSave.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'WINDOW_SHORTCUT_CONFLICT',
        message: 'conflict',
        retryable: false,
      },
    });
    renderSettings(fake);
    await screen.findByText('Salvo no Credential Manager');

    fireEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    fireEvent.keyDown(window, { key: 'F2', ctrlKey: true });

    expect(await screen.findByText('Esse atalho já está em uso.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Atalho global' }).textContent).toBe(
      'Ctrl + Alt + A',
    );
  });

  it('rejects an invalid shortcut locally without IPC', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Salvo no Credential Manager');

    fireEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    fireEvent.keyDown(window, { key: 'A' });

    expect(
      await screen.findByText('Atalho inválido. Use ao menos um modificador e uma tecla.'),
    ).toBeTruthy();
    expect(fake.settingsSave).not.toHaveBeenCalled();
  });

  it('cancels shortcut recording with Escape', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Salvo no Credential Manager');

    fireEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    expect(screen.getByRole('button', { name: 'Atalho global' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(fake.settingsSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Atalho global' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: 'Atalho global' }).textContent).toBe(
      'Ctrl + Alt + A',
    );
  });

  it('opens the renewal form from a warning', async () => {
    const warning = {
      id: 'ADO_UNAUTHORIZED',
      code: 'ADO_UNAUTHORIZED',
      severity: 'warn' as const,
      message: 'PAT expirado.',
      action: 'renew-pat' as const,
    };
    const fake = createFakeAwa({
      settingsState: createSettingsState({ warnings: [warning] }),
    });
    renderSettings(fake);
    await screen.findByText('PAT expirado.');

    const section = screen.getByRole('heading', { name: 'Pendências' }).closest('section');
    expect(section).not.toBeNull();
    fireEvent.click(within(section as HTMLElement).getByRole('button', { name: 'Renovar PAT' }));

    expect(await screen.findByLabelText(/Personal Access Token/)).toBeTruthy();
  });

  it('shows validation errors and focuses the first invalid field', async () => {
    const fake = createFakeAwa({ settingsState: withoutScope() });
    renderSettings(fake);

    fireEvent.click(await screen.findByRole('button', { name: 'Conectar' }));

    expect(await screen.findByText('Informe a organização (1–128 caracteres).')).toBeTruthy();
    expect(screen.getByLabelText(/Organização/).getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement?.id).toBe('connection-organization');
  });

  it('shows the bootstrap fallback with a reload action', async () => {
    const fake = createFakeAwa();
    fake.settingsGetState.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'IPC_INTERNAL',
        message: 'Falha interna na IPC.',
        retryable: false,
      },
    });
    renderSettings(fake);

    expect(await screen.findByText('Não foi possível carregar Settings')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeTruthy();
  });
});
