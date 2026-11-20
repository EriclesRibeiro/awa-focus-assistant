export interface SecretRedactor {
  /** Registra um valor para ser substituído por [REDACTED] em qualquer campo de log. */
  register(value: string): void;
}

/** Usado quando o Logger concreto não participa da redação. */
export class NoopSecretRedactor implements SecretRedactor {
  register(): void {
    // A proteção principal continua sendo nunca passar o PAT ao logger.
  }
}
