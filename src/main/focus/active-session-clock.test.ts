import { describe, expect, it, vi } from 'vitest';
import { ActiveSessionClock } from './active-session-clock';

describe('ActiveSessionClock', () => {
  it('measures a running segment', () => {
    const clock = new ActiveSessionClock();
    clock.start(1000);

    expect(clock.elapsed(6000)).toBe(5000);
  });

  it('freezes elapsed while suspended and resumes in a new segment', () => {
    const clock = new ActiveSessionClock();
    clock.start(1000);

    expect(clock.suspend(6000)).toBe(5000);
    expect(clock.elapsed(60_000)).toBe(5000);

    clock.resume(60_000);
    expect(clock.elapsed(65_000)).toBe(10_000);
  });

  it('does not double count repeated suspend or resume calls', () => {
    const clock = new ActiveSessionClock();
    clock.start(1000);

    expect(clock.suspend(4000)).toBe(3000);
    expect(clock.suspend(9000)).toBe(3000);

    clock.resume(9000);
    clock.resume(10_000);
    expect(clock.elapsed(11_000)).toBe(5000);
  });

  it('clamps negative deltas and reports the anomaly', () => {
    const onAnomaly = vi.fn();
    const clock = new ActiveSessionClock(onAnomaly);
    clock.start(5000);

    expect(clock.elapsed(4000)).toBe(0);
    expect(onAnomaly).toHaveBeenCalledWith({ monoDeltaMs: -1000 });
  });

  it('measures 24 hours', () => {
    const clock = new ActiveSessionClock();
    clock.start(1000);

    expect(clock.elapsed(1000 + 86_400_000)).toBe(86_400_000);
  });

  it('does not count suspended time across 48 hours', () => {
    const clock = new ActiveSessionClock();
    clock.start(0);

    clock.suspend(16 * 60 * 60 * 1000);
    clock.resume(24 * 60 * 60 * 1000);

    expect(clock.elapsed(48 * 60 * 60 * 1000)).toBe(40 * 60 * 60 * 1000);
  });
});
