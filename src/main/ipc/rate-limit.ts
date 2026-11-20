export type RateClass = 'read' | 'mutating';

export interface RateLimitConfig {
  readPerSec: number;
  readBurst: number;
  mutatingPerSec: number;
  mutatingBurst: number;
}

export interface RateDecision {
  allowed: boolean;
  retryAfterMs: number;
}

interface Bucket {
  tokens: number;
  lastMono: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly config: RateLimitConfig) {}

  consume(key: string, rateClass: RateClass, nowMono: number): RateDecision {
    const perSec = rateClass === 'read' ? this.config.readPerSec : this.config.mutatingPerSec;
    const burst = rateClass === 'read' ? this.config.readBurst : this.config.mutatingBurst;
    const bucket = this.buckets.get(key) ?? { tokens: burst, lastMono: nowMono };
    const elapsedSeconds = Math.max(0, nowMono - bucket.lastMono) / 1000;
    const tokens = Math.min(burst, bucket.tokens + elapsedSeconds * perSec);

    if (tokens >= 1) {
      this.buckets.set(key, { tokens: tokens - 1, lastMono: nowMono });
      return { allowed: true, retryAfterMs: 0 };
    }

    this.buckets.set(key, { tokens, lastMono: nowMono });
    const retryAfterMs = perSec > 0 ? ((1 - tokens) / perSec) * 1000 : 1000;
    return { allowed: false, retryAfterMs };
  }
}
