export interface SecretScope {
  /** Nome exibido da organização, como configurado. */
  organization: string;
  /** organization.trim().toLowerCase(); usado no alvo do cofre. */
  scopeKey: string;
}

/** Projeção segura para a UI: nunca contém o valor do PAT. */
export interface SecretStatus {
  hasPat: boolean;
}
