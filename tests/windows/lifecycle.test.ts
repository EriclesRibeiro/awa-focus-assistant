import { describe, expect, it, vi } from 'vitest';
import { ShutdownCoordinator } from '@main/windows/lifecycle';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

describe('ShutdownCoordinator', () => {
  it('runs the steps in order and reports success', async () => {
    const order: string[] = [];
    const coordinator = new ShutdownCoordinator({
      timeoutMs: 2000,
      logger: new RecordingLogger(),
      clock: new FakeClock(),
      steps: [
        {
          name: 'ipc',
          run: () => {
            order.push('ipc');
          },
        },
        {
          name: 'focus',
          run: () => {
            order.push('focus');
          },
        },
        {
          name: 'windows',
          run: () => {
            order.push('windows');
          },
        },
      ],
    });

    await expect(coordinator.run()).resolves.toEqual({
      durationMs: 0,
      timedOut: false,
      failures: [],
    });
    expect(order).toEqual(['ipc', 'focus', 'windows']);
  });

  it('continues after a failing step and records the failure', async () => {
    const logger = new RecordingLogger();
    const lastStep = vi.fn();
    const coordinator = new ShutdownCoordinator({
      timeoutMs: 2000,
      logger,
      clock: new FakeClock(),
      steps: [
        {
          name: 'store',
          run: () => {
            throw new Error('store failed');
          },
        },
        { name: 'windows', run: lastStep },
      ],
    });

    const result = await coordinator.run();

    expect(result.failures).toEqual(['store']);
    expect(result.timedOut).toBe(false);
    expect(lastStep).toHaveBeenCalledOnce();
    expect(logger.records).toContainEqual(
      expect.objectContaining({
        level: 'error',
        event: 'window.shutdown.step.failed',
      }),
    );
  });

  it('logs non-Error step failures', async () => {
    const logger = new RecordingLogger();
    const coordinator = new ShutdownCoordinator({
      timeoutMs: 2000,
      logger,
      clock: new FakeClock(),
      steps: [
        {
          name: 'weird',
          run: () => {
            throw Object.create(null) as Error;
          },
        },
      ],
    });

    await coordinator.run();

    expect(
      logger.records.find((record) => record.event === 'window.shutdown.step.failed')?.fields[
        'errorName'
      ],
    ).toBe('Unknown');
  });

  it('returns timedOut when a step exceeds the budget', async () => {
    const coordinator = new ShutdownCoordinator({
      timeoutMs: 5,
      logger: new RecordingLogger(),
      clock: new FakeClock(),
      steps: [
        {
          name: 'slow',
          run: () => new Promise<void>(() => undefined),
        },
      ],
    });

    await expect(coordinator.run()).resolves.toMatchObject({
      timedOut: true,
    });
  });

  it('runs only once when called concurrently', async () => {
    const step = vi.fn(() => Promise.resolve());
    const coordinator = new ShutdownCoordinator({
      timeoutMs: 2000,
      logger: new RecordingLogger(),
      clock: new FakeClock(),
      steps: [{ name: 'single', run: step }],
    });

    const [first, second] = await Promise.all([coordinator.run(), coordinator.run()]);

    expect(first).toEqual(second);
    expect(step).toHaveBeenCalledOnce();
  });
});
