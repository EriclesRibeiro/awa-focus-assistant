import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BarState } from '@shared/contracts/bar';
import type { FocusSnapshot, FocusTick } from '@shared/domain/focus';
import {
  createBarState,
  createBootstrap,
  createDetails,
  createFakeAwa,
  createFocusSnapshot,
  FAKE_TASKS,
  type FakeAwa,
} from '../../../tests/helpers/fake-awa';
import { BarStore } from '../shared/stores/bar-store';
import { BarApp } from './BarApp';

const originalHeight = window.innerHeight;

function setHeight(height: number): void {
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: height,
  });
}

function renderBar(fake: FakeAwa, height = 56) {
  setHeight(height);
  const store = new BarStore(fake.api.bar);
  const view = render(<BarApp store={store} />);
  return { ...view, store };
}

beforeEach(() => {
  setHeight(56);
});

afterEach(() => {
  cleanup();
  setHeight(originalHeight);
});

describe('BarApp', () => {
  it('renders the focused task and time in the signal label', async () => {
    const fake = createFakeAwa();
    renderBar(fake);

    const signal = await screen.findByRole('button', { name: /AWA — em foco/ });
    expect(signal.getAttribute('aria-label')).toContain(FAKE_TASKS[0]!.title);
    expect(signal.getAttribute('aria-label')).toContain('32:00');
    expect(signal.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the idle signal when nothing is focused', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        focus: createFocusSnapshot({ revision: 2, focus: null }),
      }),
    });
    renderBar(fake);

    const signal = await screen.findByRole('button', { name: /AWA —/ });
    expect(signal.getAttribute('aria-label')).toContain('nenhuma task em foco');
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('asks the main process to expand and renders the panel after the resize', async () => {
    const fake = createFakeAwa();
    renderBar(fake);
    await screen.findByRole('button', { name: /AWA —/ });

    fireEvent.click(screen.getByRole('button', { name: /AWA —/ }));
    expect(fake.setMode).toHaveBeenCalledWith('panel');

    setHeight(584);
    fireEvent(window, new Event('resize'));

    expect(await screen.findByRole('tab', { name: 'Tasks' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Detalhes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fechar painel' })).toBeTruthy();
    expect(screen.getAllByText('Em foco').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Tempo acumulado 32:00')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Tasks' }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText(FAKE_TASKS[1]!.title)).toBeTruthy();
    expect(fake.refresh).toHaveBeenCalledWith('expand');
  });

  it('collapses with Escape and returns focus to the expand button', async () => {
    const fake = createFakeAwa();
    renderBar(fake, 584);
    await screen.findByRole('tab', { name: 'Tasks' });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(fake.setMode).toHaveBeenCalledWith('signal');

    setHeight(56);
    fireEvent(window, new Event('resize'));

    await waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toMatch(/AWA —/);
    });
  });

  it('plays the lane swap when the focused task changes', async () => {
    const fake = createFakeAwa();
    const { container } = renderBar(fake);
    await screen.findByRole('button', { name: /AWA —/ });
    expect(container.querySelector('[data-swap="true"]')).toBeNull();

    act(() => {
      fake.emitSnapshot(
        createFocusSnapshot({
          revision: 5,
          focus: {
            workItemId: 4822,
            sessionId: 'session-4822',
            startedAtUtc: '2026-11-20T12:00:00.000Z',
            elapsedMs: 0,
            totalMs: 0,
            suspended: false,
          },
        }),
      );
    });

    expect(container.querySelector('[data-swap="true"]')).not.toBeNull();
  });

  it('plays the lane swap when the task changes from the panel', async () => {
    const fake = createFakeAwa();
    const { container } = renderBar(fake);
    await screen.findByRole('button', { name: /AWA —/ });

    setHeight(584);
    fireEvent(window, new Event('resize'));
    await screen.findByRole('tab', { name: 'Tasks' });

    act(() => {
      fake.emitSnapshot(
        createFocusSnapshot({
          revision: 6,
          focus: {
            workItemId: 4822,
            sessionId: 'session-4822',
            startedAtUtc: '2026-11-20T12:00:00.000Z',
            elapsedMs: 0,
            totalMs: 0,
            suspended: false,
          },
        }),
      );
    });
    expect(container.querySelector('[data-swap="true"]')).toBeNull();

    setHeight(56);
    fireEvent(window, new Event('resize'));

    await waitFor(() => {
      expect(container.querySelector('[data-swap="true"]')).not.toBeNull();
    });
  });

  it('toggles pause from the panel header', async () => {
    const fake = createFakeAwa();
    renderBar(fake, 584);
    const pause = await screen.findByRole('button', { name: 'Pausar sessão' });

    fireEvent.click(pause);

    expect(fake.setPaused).toHaveBeenCalledWith(true);
  });

  it('marks the shell with the anchor from state', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({ anchor: 'left' }),
      }),
    });
    const { container } = renderBar(fake);
    await screen.findByRole('button', { name: /AWA —/ });

    expect(container.querySelector('main')?.getAttribute('data-anchor')).toBe('left');
  });

  it('selects a task and opens its details', async () => {
    const fake = createFakeAwa();
    renderBar(fake, 584);
    await screen.findByRole('tab', { name: 'Tasks' });

    fireEvent.click(screen.getByRole('button', { name: /Corrigir timeout de sessão/ }));

    await waitFor(() => {
      expect(fake.selectTask).toHaveBeenCalledWith(4822, expect.stringMatching(/^ui-/));
    });
    expect(await screen.findByText('Descrição da task.')).toBeTruthy();
    expect(screen.getByText('Critério 1')).toBeTruthy();
    expect(screen.getByText('Critério 2')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Detalhes' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('retries a pending transition from the warning action', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({
          warnings: [
            {
              id: 'ADO_TRANSITION_PENDING:4821',
              code: 'ADO_TRANSITION_PENDING',
              severity: 'warn',
              message: 'Transição de estado pendente.',
              action: 'retry',
              workItemId: 4821,
            },
          ],
        }),
      }),
    });
    renderBar(fake, 584);

    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => {
      expect(fake.retryTransition).toHaveBeenCalledOnce();
    });
  });

  it('opens Settings from a PAT warning', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({
          connection: {
            status: 'expired',
            lastRefreshAtUtc: null,
            nextRefreshAllowedAtUtc: null,
          },
          warnings: [
            {
              id: 'ADO_UNAUTHORIZED',
              code: 'ADO_UNAUTHORIZED',
              severity: 'warn',
              message: 'PAT expirado. Renove para atualizar.',
              action: 'renew-pat',
            },
          ],
        }),
      }),
    });
    renderBar(fake, 584);

    fireEvent.click(await screen.findByRole('button', { name: 'Renovar PAT' }));

    await waitFor(() => {
      expect(fake.openSettings).toHaveBeenCalledOnce();
    });
  });

  it('keeps the cached list visible when offline', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({
          connection: {
            status: 'offline',
            lastRefreshAtUtc: null,
            nextRefreshAllowedAtUtc: null,
          },
          cache: { fetchedAtUtc: null, stale: true, items: FAKE_TASKS },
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
      }),
    });
    renderBar(fake, 584);

    expect(
      await screen.findByRole('button', { name: /Refatorar fluxo de autenticação/ }),
    ).toBeTruthy();
    expect(screen.getByText('Sem conexão. Exibindo a última lista carregada.')).toBeTruthy();
    expect(screen.getByText('Offline', { exact: true })).toBeTruthy();
  });

  it('renders hostile work item content as text, never as HTML', async () => {
    const hostileTitle = '<script>window.__awa=1</script>';
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({
          cache: {
            fetchedAtUtc: null,
            stale: false,
            items: [
              {
                ...FAKE_TASKS[0]!,
                title: hostileTitle,
              },
            ],
          },
        }),
      }),
    });
    fake.getDetails.mockResolvedValueOnce({
      ok: true,
      value: createDetails({
        details: {
          workItemId: 4821,
          descriptionText: '<img src=x onerror="window.__awa=2">',
          acceptanceCriteriaText: '<iframe src="https://evil.example"></iframe>',
          fetchedAtUtc: '2026-11-20T12:00:00.000Z',
        },
      }),
    });
    const { container } = renderBar(fake, 584);

    expect((await screen.findAllByText(hostileTitle)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Detalhes' }));

    expect(await screen.findByText('<img src=x onerror="window.__awa=2">')).toBeTruthy();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('shows the bootstrap fallback with a reload action', async () => {
    const fake = createFakeAwa();
    fake.getState.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'IPC_INTERNAL',
        message: 'Falha interna na IPC.',
        retryable: false,
      },
    });
    renderBar(fake);

    expect(await screen.findByText('Não foi possível carregar a barra')).toBeTruthy();
    expect(screen.getByText('Falha interna na IPC.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeTruthy();
  });

  it('ignores older bar and focus revisions and ticks from other sessions', async () => {
    const fake = createFakeAwa();
    const { store } = renderBar(fake, 584);
    await screen.findByRole('tab', { name: 'Tasks' });

    const olderState: BarState = createBarState({
      revision: 0,
      warnings: [
        {
          id: 'OLD',
          code: 'OLD',
          severity: 'warn',
          message: 'Aviso antigo',
          action: 'none',
        },
      ],
    });
    act(() => {
      fake.emitBarState(olderState);
    });
    expect(screen.queryByText('Aviso antigo')).toBeNull();

    const otherSession: FocusTick = {
      sessionId: 'other-session',
      workItemId: 4821,
      elapsedMs: 1,
      totalMs: 1,
      atUtc: '2026-11-20T12:00:00.000Z',
    };
    act(() => {
      fake.emitTick(otherSession);
    });
    expect(screen.getAllByText('32:00').length).toBeGreaterThan(0);

    const newerFocus: FocusSnapshot = createFocusSnapshot({
      revision: 5,
      focus: {
        workItemId: 4822,
        sessionId: 'session-4822',
        startedAtUtc: '2026-11-20T12:00:00.000Z',
        elapsedMs: 0,
        totalMs: 0,
        suspended: false,
      },
    });
    act(() => {
      fake.emitSnapshot(newerFocus);
    });
    expect(await screen.findByRole('button', { name: /Corrigir timeout de sessão/ })).toBeTruthy();
    expect(store.getSnapshot().focus?.revision).toBe(5);
  });

  it('updates the row total on a tick', async () => {
    const fake = createFakeAwa();
    renderBar(fake, 584);
    await screen.findByRole('tab', { name: 'Tasks' });

    act(() => {
      fake.emitTick({
        sessionId: 'session-1',
        workItemId: 4821,
        elapsedMs: 126_000,
        totalMs: 1_921_000,
        atUtc: '2026-11-20T12:00:01.000Z',
      });
    });

    expect(screen.getAllByText('32:01').length).toBeGreaterThan(0);
  });

  it('paginates the list at 100 tasks and shows more', async () => {
    const items = Array.from({ length: 150 }, (_, index) => ({
      ...FAKE_TASKS[0]!,
      workItemId: index + 1,
      title: `Task ${index + 1}`,
    }));
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({
          cache: { fetchedAtUtc: '2026-11-20T12:00:00.000Z', stale: false, items },
        }),
        focus: createFocusSnapshot({ revision: 2, focus: null }),
      }),
    });
    renderBar(fake, 584);

    await screen.findByText('Mostrar mais (50)');
    const rowCount = (): number =>
      screen.getAllByRole('button').filter((button) => /^Task \d+/.test(button.textContent ?? ''))
        .length;
    expect(rowCount()).toBe(100);

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais (50)' }));

    await waitFor(() => {
      expect(rowCount()).toBe(150);
    });
  });

  it('opens the work item in the browser and collapses the panel', async () => {
    const fake = createFakeAwa();
    renderBar(fake, 584);
    await screen.findByRole('tab', { name: 'Detalhes' });

    fireEvent.click(screen.getByRole('tab', { name: 'Detalhes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir no Azure DevOps' }));

    await waitFor(() => {
      expect(fake.openWorkItem).toHaveBeenCalledWith(4821);
      expect(fake.setMode).toHaveBeenLastCalledWith('signal');
    });
  });

  it('hides the focus section when authentication needs attention', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({
          connection: {
            status: 'missing-secret',
            lastRefreshAtUtc: null,
            nextRefreshAllowedAtUtc: null,
          },
          warnings: [
            {
              id: 'ADO_MISSING_SECRET',
              code: 'ADO_MISSING_SECRET',
              severity: 'error',
              message: 'Nenhum PAT configurado.',
              action: 'reconnect',
            },
          ],
        }),
      }),
    });
    renderBar(fake, 584);

    expect(await screen.findByText('Outras tasks')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Refatorar fluxo de autenticação/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Corrigir timeout de sessão/ })).toBeTruthy();
    expect(screen.getByText('Sem PAT')).toBeTruthy();
  });
});
