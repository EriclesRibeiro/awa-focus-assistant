import {
  KeyringError,
  type KeyringFailureKind,
  type KeyringPort,
} from '@main/secrets/keyring-port';
import { InMemoryKeyring } from './in-memory-keyring';

export type FaultyOperation = 'set' | 'get' | 'delete';

export interface FaultRule {
  operation: FaultyOperation;
  kind?: KeyringFailureKind;
  message?: string;
  skip?: number;
  times?: number;
}

export class FaultyKeyring implements KeyringPort {
  private readonly counters = new Map<number, number>();

  constructor(
    readonly inner: InMemoryKeyring,
    private readonly rules: readonly FaultRule[],
  ) {}

  async setPassword(
    target: string,
    service: string,
    username: string,
    password: string,
  ): Promise<void> {
    this.maybeFail('set');
    await this.inner.setPassword(target, service, username, password);
  }

  async getPassword(target: string, service: string, username: string): Promise<string | null> {
    this.maybeFail('get');
    return this.inner.getPassword(target, service, username);
  }

  async deletePassword(target: string, service: string, username: string): Promise<boolean> {
    this.maybeFail('delete');
    return this.inner.deletePassword(target, service, username);
  }

  private maybeFail(operation: FaultyOperation): void {
    for (const [index, rule] of this.rules.entries()) {
      if (rule.operation !== operation) {
        continue;
      }

      const count = (this.counters.get(index) ?? 0) + 1;
      this.counters.set(index, count);
      const skip = rule.skip ?? 0;
      const times = rule.times ?? 1;
      if (count > skip && count <= skip + times) {
        const kind = rule.kind ?? 'unknown';
        if (kind === 'not-found') {
          throw new Error(rule.message ?? 'NoEntry');
        }
        throw new KeyringError(kind, rule.message ?? `injected ${operation} failure`);
      }
    }
  }
}
