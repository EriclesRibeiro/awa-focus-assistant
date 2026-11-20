import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BarApp } from './BarApp';

function installAwa(
  getInfo = vi.fn().mockResolvedValue({ version: '1.2.3', platform: 'win32' }),
  openSettings = vi.fn().mockResolvedValue(undefined),
): { getInfo: ReturnType<typeof vi.fn>; openSettings: ReturnType<typeof vi.fn> } {
  window.awa = { app: { getInfo, openSettings } };
  return { getInfo, openSettings };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('BarApp', () => {
  it('renders the harness title and app info', async () => {
    installAwa();
    render(<BarApp />);

    expect(screen.getByText('AWA — Harness')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(/v1\.2\.3/)).toBeTruthy();
    });
  });

  it('opens Settings through the preload API', () => {
    const { openSettings } = installAwa();
    render(<BarApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Settings' }));

    expect(openSettings).toHaveBeenCalledOnce();
  });

  it('shows an error when app info fails', async () => {
    installAwa(vi.fn().mockRejectedValue(new Error('boom')));
    render(<BarApp />);

    await waitFor(() => {
      expect(screen.getByText('Falha ao carregar informações do app.')).toBeTruthy();
    });
  });
});
