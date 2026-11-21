import axe from 'axe-core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBarState, createFakeAwa, createSettingsState } from '../helpers/fake-awa';
import { BarApp } from '@renderer/bar/BarApp';
import { SettingsApp } from '@renderer/settings/SettingsApp';
import { BarStore } from '@renderer/shared/stores/bar-store';
import { SettingsStore } from '@renderer/shared/stores/settings-store';

const originalHeight = window.innerHeight;

function setHeight(height: number): void {
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: height,
  });
}

async function audit(container: HTMLElement) {
  document.documentElement.lang = 'pt-BR';
  document.title = 'AWA';
  const results = await axe.run(container, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    },
    rules: {
      'color-contrast': { enabled: false },
    },
  });
  return results.violations.map((violation) => ({
    id: violation.id,
    nodes: violation.nodes.map((node) => node.target),
  }));
}

beforeEach(() => {
  setHeight(56);
});

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => null,
  });
});

afterEach(() => {
  cleanup();
  setHeight(originalHeight);
});

describe('accessibility audit', () => {
  it('has no WCAG A/AA violations in the compact bar', async () => {
    const fake = createFakeAwa();
    window.awa = fake.api;
    const { container } = render(<BarApp store={new BarStore(fake.api.bar)} />);
    await screen.findByText('Refatorar fluxo de autenticação');

    expect(await audit(container)).toEqual([]);
  });

  it('has no WCAG A/AA violations in the expanded panel', async () => {
    setHeight(584);
    const fake = createFakeAwa({
      bootstrap: {
        state: createBarState({
          warnings: [
            {
              id: 'ADO_OFFLINE',
              code: 'ADO_OFFLINE',
              severity: 'warn',
              message: 'Sem conexão. Exibindo a última lista carregada.',
              action: 'retry',
            },
          ],
        }),
        focus: {
          revision: 1,
          focus: {
            workItemId: 4821,
            sessionId: 'session-1',
            startedAtUtc: '2026-11-20T12:00:00.000Z',
            elapsedMs: 1000,
            totalMs: 1_920_000,
            suspended: false,
          },
          updatedAtUtc: '2026-11-20T12:00:00.000Z',
        },
      },
    });
    window.awa = fake.api;
    const { container } = render(<BarApp store={new BarStore(fake.api.bar)} />);
    await screen.findByRole('tab', { name: 'Tasks' });
    await screen.findByText('Sem conexão. Exibindo a última lista carregada.');

    expect(await audit(container)).toEqual([]);
  });

  it('has no WCAG A/AA violations in Settings', async () => {
    const fake = createFakeAwa({
      settingsState: createSettingsState({
        warnings: [
          {
            id: 'ADO_OFFLINE',
            code: 'ADO_OFFLINE',
            severity: 'warn',
            message: 'Sem conexão com o Azure DevOps.',
            action: 'reconnect',
          },
        ],
      }),
    });
    window.awa = fake.api;
    const { container } = render(<SettingsApp store={new SettingsStore(fake.api.settings)} />);
    await screen.findByText('Contoso');

    expect(await audit(container)).toEqual([]);
  });
});
