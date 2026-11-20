import { describe, expect, it } from 'vitest';
import { NodeTimerPort } from './node-timer-port';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('NodeTimerPort', () => {
  it('runs a one-shot timer', async () => {
    const port = new NodeTimerPort();
    let calls = 0;

    port.after(5, () => {
      calls += 1;
    });
    await wait(25);

    expect(calls).toBe(1);
  });

  it('repeats until disposed', async () => {
    const port = new NodeTimerPort();
    let calls = 0;
    const timer = port.every(5, () => {
      calls += 1;
    });

    await wait(25);
    timer.dispose();
    const callsAtDispose = calls;
    await wait(25);

    expect(callsAtDispose).toBeGreaterThan(0);
    expect(calls).toBe(callsAtDispose);
  });
});
