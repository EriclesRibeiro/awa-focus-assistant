import type { SecretScope } from '@shared/domain/secret';
import type {
  CommitOutcome,
  PendingTransition,
  PersistedCacheData,
  PersistedConfig,
  PersistedScope,
} from '@shared/domain/store';
import type { HttpClient } from './http-client';

export interface SecretPort {
  readPat(scope: SecretScope): Promise<string | null>;
  savePat(scope: SecretScope, pat: string): Promise<void>;
  deletePat(scope: SecretScope): Promise<boolean>;
}

export interface CachePort {
  read(): PersistedCacheData;
  save(data: PersistedCacheData): Promise<CommitOutcome>;
}

export interface ScopeStorePort {
  /** Primeira conexão ou troca de organização; preserva sessões se o scopeKey for o mesmo. */
  initialize(scope: PersistedScope, config: PersistedConfig): Promise<CommitOutcome>;
}

export interface PendingPort {
  read(): PendingTransition | null;
  save(pending: PendingTransition | null): Promise<CommitOutcome>;
}

export interface FocusPort {
  currentWorkItemId(): number | null;
  latestSessionId(): string | null;
}

export interface ConfigPort {
  automationEnabled(): boolean;
  currentConfig(): PersistedConfig;
}

export type { HttpClient };
