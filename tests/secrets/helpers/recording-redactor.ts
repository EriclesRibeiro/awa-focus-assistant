import type { SecretRedactor } from '@main/secrets/secret-redaction';

export class RecordingRedactor implements SecretRedactor {
  readonly values: string[] = [];

  register(value: string): void {
    this.values.push(value);
  }
}
