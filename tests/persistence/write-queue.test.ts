import { describe, expect, it } from 'vitest';
import { WriteQueue } from '@main/persistence/write-queue';

describe('WriteQueue', () => {
  it('serializes and returns values', async () => {
    const queue = new WriteQueue();
    const order: string[] = [];

    const first = queue.run(async () => {
      order.push('first');
      await Promise.resolve();
      order.push('first:end');
      return 1;
    });
    const second = queue.run(() => {
      order.push('second');
      return 2;
    });

    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(['first', 'first:end', 'second']);
  });

  it('continues after a rejection and drains', async () => {
    const queue = new WriteQueue();

    await expect(
      queue.run(() => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(queue.run(() => 'ok')).resolves.toBe('ok');
    await expect(queue.drain()).resolves.toBeUndefined();
  });

  it('rejects new work after close', async () => {
    const queue = new WriteQueue();
    queue.close();

    await expect(queue.run(() => 'no')).rejects.toMatchObject({ code: 'STORE_CLOSED' });
  });
});
