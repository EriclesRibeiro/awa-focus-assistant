export interface Clock {
  nowMonoMs(): number;
  nowUtc(): string;
}
