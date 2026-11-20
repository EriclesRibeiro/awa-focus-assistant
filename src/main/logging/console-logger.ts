import type { LogFields, Logger } from '../focus/ports';

export class ConsoleLogger implements Logger {
  constructor(private readonly baseFields: LogFields = {}) {}

  debug(): void {
    // A implementação rotativa entra na fase 2; debug não vai para o console.
  }

  info(): void {
    // A implementação rotativa entra na fase 2; info não vai para o console.
  }

  warn(event: string, fields: LogFields = {}): void {
    console.warn(event, { ...this.baseFields, ...fields });
  }

  error(event: string, fields: LogFields = {}): void {
    console.error(event, { ...this.baseFields, ...fields });
  }

  child(fields: LogFields): Logger {
    return new ConsoleLogger({ ...this.baseFields, ...fields });
  }
}
