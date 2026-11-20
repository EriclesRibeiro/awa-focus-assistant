import type { Clock } from '@main/focus/ports';

const DEFAULT_UTC = '2026-11-20T12:00:00.000Z';
const DEFAULT_MONO_MS = 1000;

export class FakeClock implements Clock {
  private monoMs: number;
  private wallMs: number;

  constructor(startUtc = DEFAULT_UTC, startMonoMs = DEFAULT_MONO_MS) {
    this.wallMs = Date.parse(startUtc);
    this.monoMs = startMonoMs;
  }

  nowMonoMs(): number {
    return this.monoMs;
  }

  nowUtc(): string {
    return new Date(this.wallMs).toISOString();
  }

  advance(ms: number): void {
    this.advanceMono(ms);
    this.advanceWall(ms);
  }

  advanceMono(ms: number): void {
    this.monoMs += ms;
  }

  advanceWall(ms: number): void {
    this.wallMs += ms;
  }

  setMono(ms: number): void {
    this.monoMs = ms;
  }

  setWall(utc: string): void {
    this.wallMs = Date.parse(utc);
  }
}
