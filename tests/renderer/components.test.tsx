import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FocusSnapshot } from '@shared/domain/focus';
import { useCommand } from '@renderer/shared/hooks/use-command';
import { createFocusSnapshot } from '../helpers/fake-awa';
import { TimerText, LiveTotal } from '@renderer/bar/components/timer-text';
import { orderTasks } from '@renderer/bar/BarApp';
import { FAKE_TASKS } from '../helpers/fake-awa';
import { TickStore } from '@renderer/shared/stores/tick-store';

afterEach(cleanup);

describe('useCommand', () => {
  function Probe({
    action,
  }: {
    action: () => Promise<
      | { ok: true; value: string }
      | { ok: false; error: { code: string; message: string; retryable: boolean } }
    >;
  }) {
    const command = useCommand(action);
    return (
      <div>
        <button
          type="button"
          disabled={command.state.status === 'pending'}
          onClick={() => {
            void command.run();
          }}
        >
          run
        </button>
        <span data-testid="status">{command.state.status}</span>
        <button type="button" onClick={command.reset}>
          reset
        </button>
      </div>
    );
  }

  it('moves through pending and success', async () => {
    let resolve!: (value: { ok: true; value: string }) => void;
    const action = vi.fn(
      () =>
        new Promise<{ ok: true; value: string }>((done) => {
          resolve = done;
        }),
    );
    render(<Probe action={action} />);

    fireEvent.click(screen.getByRole('button', { name: 'run' }));
    expect(screen.getByTestId('status').textContent).toBe('pending');

    await act(async () => {
      await Promise.resolve();
      resolve({ ok: true, value: 'done' });
    });
    expect(screen.getByTestId('status').textContent).toBe('success');
  });

  it('exposes errors and can reset', async () => {
    render(
      <Probe
        action={() =>
          Promise.resolve({
            ok: false as const,
            error: {
              code: 'ADO_UNAUTHORIZED',
              message: 'unauthorized',
              retryable: false,
            },
          })
        }
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'run' }));
    await screen.findByText('error');
    fireEvent.click(screen.getByRole('button', { name: 'reset' }));
    expect(screen.getByTestId('status').textContent).toBe('idle');
  });

  it('guards against a double run while pending', async () => {
    let release!: () => void;
    const action = vi.fn(
      () =>
        new Promise<{ ok: true; value: string }>((resolve) => {
          release = () => resolve({ ok: true, value: 'done' });
        }),
    );
    render(<Probe action={action} />);

    fireEvent.click(screen.getByRole('button', { name: 'run' }));
    fireEvent.click(screen.getByRole('button', { name: 'run' }));
    expect(action).toHaveBeenCalledOnce();

    await act(async () => {
      await Promise.resolve();
      release();
    });
  });

  it('maps a thrown action to IPC_INTERNAL', async () => {
    function ThrowingProbe() {
      const command = useCommand(() => Promise.reject(new Error('boom')));
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              void command.run();
            }}
          >
            throw
          </button>
          <span>{command.state.status}</span>
          <span>{command.state.status === 'error' ? command.state.error.code : ''}</span>
        </div>
      );
    }
    render(<ThrowingProbe />);

    fireEvent.click(screen.getByRole('button', { name: 'throw' }));

    expect(await screen.findByText('error')).toBeTruthy();
    expect(screen.getByText('IPC_INTERNAL')).toBeTruthy();
  });
});

describe('timer isolation', () => {
  it('re-renders TimerText and LiveTotal without re-rendering the list', () => {
    const ticks = new TickStore();
    const focus: FocusSnapshot = createFocusSnapshot();
    const listRender = vi.fn();

    function ListProbe() {
      listRender();
      return <div>lista</div>;
    }

    function App() {
      return (
        <div>
          <TimerText focus={focus.focus} ticks={ticks} />
          <LiveTotal
            sessionId={focus.focus?.sessionId ?? null}
            totalMs={focus.focus?.totalMs ?? 0}
            ticks={ticks}
          />
          <ListProbe />
        </div>
      );
    }

    render(<App />);
    expect(listRender).toHaveBeenCalledTimes(1);

    act(() => {
      ticks.apply(
        {
          sessionId: 'session-1',
          workItemId: 4821,
          elapsedMs: 1_921_000,
          totalMs: 1_930_000,
          atUtc: '2026-11-20T12:00:01.000Z',
        },
        focus,
      );
    });

    expect(screen.getByLabelText('Tempo acumulado 32:10')).toBeTruthy();
    expect(listRender).toHaveBeenCalledTimes(1);
  });
});

describe('orderTasks', () => {
  it('moves the focused task first without duplicating it', () => {
    expect(orderTasks(FAKE_TASKS, 4822).map((task) => task.workItemId)).toEqual([4822, 4821, 4823]);
    expect(orderTasks(FAKE_TASKS, 4821).map((task) => task.workItemId)).toEqual([4821, 4822, 4823]);
    expect(orderTasks(FAKE_TASKS, undefined)).toEqual(FAKE_TASKS);
    expect(orderTasks(FAKE_TASKS, 9999)).toEqual(FAKE_TASKS);
    expect(orderTasks([], 1)).toEqual([]);
  });
});
