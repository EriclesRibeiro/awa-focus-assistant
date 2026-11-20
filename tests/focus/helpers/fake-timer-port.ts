import type { Disposable } from '@shared/domain/focus';
import type { TimerPort } from '@main/focus/ports';

interface ScheduledTimer {
  id: number;
  dueMs: number;
  intervalMs: number | null;
  callback: () => void;
}

export class FakeTimerPort implements TimerPort {
  private nowMs = 0;
  private nextId = 1;
  private readonly timers = new Map<number, ScheduledTimer>();

  every(intervalMs: number, callback: () => void): Disposable {
    return this.schedule(intervalMs, intervalMs, callback);
  }

  after(delayMs: number, callback: () => void): Disposable {
    return this.schedule(delayMs, null, callback);
  }

  advance(ms: number): void {
    const target = this.nowMs + Math.max(0, ms);

    for (;;) {
      const next = this.nextDue(target);
      if (!next) {
        break;
      }

      this.nowMs = next.dueMs;
      if (next.intervalMs === null) {
        this.timers.delete(next.id);
      } else {
        next.dueMs += next.intervalMs;
      }
      next.callback();
    }

    this.nowMs = target;
  }

  get pendingCount(): number {
    return this.timers.size;
  }

  private schedule(delayMs: number, intervalMs: number | null, callback: () => void): Disposable {
    const id = this.nextId;
    this.nextId += 1;
    const timer: ScheduledTimer = {
      id,
      dueMs: this.nowMs + Math.max(0, delayMs),
      intervalMs,
      callback,
    };
    this.timers.set(id, timer);

    return {
      dispose: () => {
        this.timers.delete(id);
      },
    };
  }

  private nextDue(targetMs: number): ScheduledTimer | undefined {
    let next: ScheduledTimer | undefined;

    for (const timer of this.timers.values()) {
      if (timer.dueMs > targetMs) {
        continue;
      }
      if (!next || timer.dueMs < next.dueMs || (timer.dueMs === next.dueMs && timer.id < next.id)) {
        next = timer;
      }
    }

    return next;
  }
}
