import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

async function openPreferences(): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: 'Preferências' }));
  await screen.findByText('Mover para Em andamento ao fixar');
}

afterEach(cleanup);

describe('SettingsApp', () => {
  it('renders the connected account and footer info', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);

    expect(await screen.findByText('Contoso')).toBeTruthy();
    expect(screen.getByText('Portal')).toBeTruthy();
    expect(screen.getByText('Configurado')).toBeTruthy();
    expect(screen.getAllByText('Conectado').length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.getByText('AWA 0.1.0 · Windows')).toBeTruthy();
    });
    expect(screen.getByRole('tab', { name: 'Conexão' }).getAttribute('aria-selected')).toBe('true');
  });

  it('switches between Conexão and Preferências', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');

    await openPreferences();

    expect(screen.getByRole('tab', { name: 'Preferências' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByText('A transição é feita uma vez, sem reverter.')).toBeTruthy();
  });

  it('connects with organization, project and PAT, then clears the form', async () => {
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
    await screen.findByText('Configurado');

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

    fireEvent.click(screen.getByRole('button', { name: 'Trocar projeto' }));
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

    fireEvent.click(screen.getByRole('button', { name: 'Trocar projeto' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(fake.changeProject).not.toHaveBeenCalled();
  });

  it('saves the automation preference explicitly', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');
    await openPreferences();

    const toggle = screen.getByRole('switch', { name: 'Automação ativa' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(fake.settingsSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));

    await waitFor(() => {
      expect(fake.settingsSave).toHaveBeenCalledWith(
        expect.objectContaining({ automationEnabled: false }),
      );
    });
    expect(await screen.findByText('Preferências salvas.')).toBeTruthy();
  });

  it('reverts unsaved preferences on reset and failed save', async () => {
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
    await screen.findByText('Contoso');
    await openPreferences();

    const toggle = screen.getByRole('switch', { name: 'Automação ativa' });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));

    expect(await screen.findByText('Não foi possível gravar a configuração.')).toBeTruthy();
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Redefinir' }));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(fake.settingsSave).toHaveBeenCalledOnce();
  });

  it('records a shortcut locally and saves it with the preferences', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');
    await openPreferences();

    fireEvent.click(screen.getByRole('button', { name: 'Atalho global' }));
    fireEvent.keyDown(window, {
      key: 'F2',
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByRole('button', { name: 'Atalho global' }).textContent).toBe(
      'Ctrl + Shift + F2',
    );
    expect(fake.settingsSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));

    await waitFor(() => {
      expect(fake.settingsSave).toHaveBeenCalledWith(
        expect.objectContaining({
          globalShortcut: 'CommandOrControl+Shift+F2',
        }),
      );
    });
  });

  it('reverts the shortcut when the new one is taken', async () => {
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
    await screen.findByText('Contoso');
    await openPreferences();

    fireEvent.click(screen.getByRole('button', { name: 'Atalho global' }));
    fireEvent.keyDown(window, { key: 'F2', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));

    expect(await screen.findByText('Esse atalho já está em uso.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Atalho global' }).textContent).toBe(
      'Ctrl + Alt + A',
    );
  });

  it('rejects an invalid shortcut locally without IPC', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');
    await openPreferences();

    fireEvent.click(screen.getByRole('button', { name: 'Atalho global' }));
    fireEvent.keyDown(window, { key: 'A' });

    expect(
      await screen.findByText('Atalho inválido. Use ao menos um modificador e uma tecla.'),
    ).toBeTruthy();
    expect(fake.settingsSave).not.toHaveBeenCalled();
  });

  it('cancels shortcut recording with Escape', async () => {
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');
    await openPreferences();

    fireEvent.click(screen.getByRole('button', { name: 'Atalho global' }));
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

    const buttons = screen.getAllByRole('button', { name: 'Renovar PAT' });
    fireEvent.click(buttons[0]!);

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

  it('closes the frameless window through the custom X', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    const fake = createFakeAwa();
    renderSettings(fake);
    await screen.findByText('Contoso');

    fireEvent.click(screen.getByRole('button', { name: 'Fechar configurações' }));

    expect(close).toHaveBeenCalledOnce();
    close.mockRestore();
  });
});
