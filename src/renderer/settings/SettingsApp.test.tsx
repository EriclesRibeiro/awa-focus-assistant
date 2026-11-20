import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppInfo } from '@shared/contracts/app';
import type { IpcResult } from '@shared/contracts/ipc';
import { createFakeAwa } from '../../../tests/helpers/fake-awa';
import { SettingsApp } from './SettingsApp';

afterEach(cleanup);

describe('SettingsApp', () => {
  it('renders the settings title and app info', async () => {
    const fake = createFakeAwa();
    window.awa = fake.api;

    render(<SettingsApp />);

    expect(screen.getByText('Settings — Harness')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('0.1.0')).toBeTruthy();
    });
    expect(screen.getByText('win32')).toBeTruthy();
  });

  it('shows an error when app info fails', async () => {
    const fake = createFakeAwa(
      vi.fn<() => Promise<IpcResult<AppInfo>>>().mockRejectedValue(new Error('boom')),
    );
    window.awa = fake.api;

    render(<SettingsApp />);

    await waitFor(() => {
      expect(screen.getByText('Não foi possível carregar as informações do app.')).toBeTruthy();
    });
  });
});
