export interface ClockAnomaly {
  monoDeltaMs: number;
}

export class ActiveSessionClock {
  private accumulatedMs = 0;
  private segmentStartedAtMono: number | null = null;

  constructor(private readonly onAnomaly?: (anomaly: ClockAnomaly) => void) {}

  start(nowMonoMs: number): void {
    this.accumulatedMs = 0;
    this.segmentStartedAtMono = nowMonoMs;
  }

  suspend(nowMonoMs: number): number {
    if (this.segmentStartedAtMono !== null) {
      this.accumulatedMs += this.delta(nowMonoMs);
      this.segmentStartedAtMono = null;
    }
    return this.accumulatedMs;
  }

  resume(nowMonoMs: number): void {
    if (this.segmentStartedAtMono === null) {
      this.segmentStartedAtMono = nowMonoMs;
    }
  }

  elapsed(nowMonoMs: number): number {
    if (this.segmentStartedAtMono === null) {
      return this.accumulatedMs;
    }
    return this.accumulatedMs + this.delta(nowMonoMs);
  }

  stop(): void {
    this.segmentStartedAtMono = null;
  }

  private delta(nowMonoMs: number): number {
    const delta = nowMonoMs - (this.segmentStartedAtMono ?? nowMonoMs);
    if (delta < 0) {
      this.onAnomaly?.({ monoDeltaMs: delta });
      return 0;
    }
    return delta;
  }
}
