import { describe, expect, it } from 'vitest';
import { CommandQueue } from './command-queue';

describe('CommandQueue', () => {
  it('serializes commands in order', async () => {
    const queue = new CommandQueue();
    const order: string[] = [];

    const first = queue.run(async () => {
      order.push('first:start');
      await Promise.resolve();
      order.push('first:end');
      return 1;
    });
    const second = queue.run(() => {
      order.push('second');
      return 2;
    });

    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(['first:start', 'first:end', 'second']);
  });

  it('continues after a rejected command', async () => {
    const queue = new CommandQueue();

    await expect(
      queue.run(() => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    await expect(queue.run(() => 42)).resolves.toBe(42);
  });
});
