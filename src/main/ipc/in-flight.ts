export class InFlight {
  private readonly keys = new Set<string>();

  isBusy(key: string): boolean {
    return this.keys.has(key);
  }

  async run<T>(key: string, operation: () => Promise<T>): Promise<T> {
    this.keys.add(key);
    try {
      return await operation();
    } finally {
      this.keys.delete(key);
    }
  }
}
