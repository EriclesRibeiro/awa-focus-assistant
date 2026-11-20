import type { FocusSnapshot, FocusTick } from '@shared/domain/focus';

export class TickStore {
  private tick: FocusTick | null = null;
  private sessionId: string | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): FocusTick | null => this.tick;

  apply(tick: FocusTick, focus: FocusSnapshot | null): void {
    if (!focus?.focus || focus.focus.sessionId !== tick.sessionId) {
      return;
    }

    if (this.sessionId !== tick.sessionId) {
      this.sessionId = tick.sessionId;
      this.tick = tick;
      this.notify();
      return;
    }

    if (this.tick && tick.elapsedMs < this.tick.elapsedMs) {
      return;
    }

    this.tick = tick;
    this.notify();
  }

  reset(sessionId: string | null): void {
    if (this.sessionId === sessionId) {
      return;
    }
    this.sessionId = sessionId;
    this.tick = null;
    this.notify();
  }

  clear(): void {
    this.sessionId = null;
    this.tick = null;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
