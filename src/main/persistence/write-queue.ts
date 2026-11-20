import { StoreError } from './errors';

export class WriteQueue {
  private tail: Promise<void> = Promise.resolve();
  private closed = false;

  run<T>(operation: () => T | Promise<T>): Promise<T> {
    if (this.closed) {
      return Promise.reject(new StoreError('STORE_CLOSED', 'O store está fechado.'));
    }

    const result = this.tail.then(operation, operation);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  drain(): Promise<void> {
    return this.tail;
  }

  close(): void {
    this.closed = true;
  }
}
