import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppInfo } from '@shared/contracts/app';
import type { IpcResult } from '@shared/contracts/ipc';
import { createFakeAwa } from '../../../tests/helpers/fake-awa';
import { BarApp } from './BarApp';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('BarApp', () => {
  it('renders the harness title and app info', async () => {
    const fake = createFakeAwa();
    window.awa = fake.api;
    render(<BarApp />);

    expect(screen.getByText('AWA — Harness')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(/v0\.1\.0/)).toBeTruthy();
    });
  });

  it('opens Settings through the preload API', () => {
    const fake = createFakeAwa();
    window.awa = fake.api;
    render(<BarApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Settings' }));

    expect(fake.openSettings).toHaveBeenCalledOnce();
  });

  it('shows an error when app info fails', async () => {
    const fake = createFakeAwa(
      vi.fn<() => Promise<IpcResult<AppInfo>>>().mockRejectedValue(new Error('boom')),
    );
    window.awa = fake.api;
    render(<BarApp />);

    await waitFor(() => {
      expect(screen.getByText('Falha ao carregar informações do app.')).toBeTruthy();
    });
  });
});
