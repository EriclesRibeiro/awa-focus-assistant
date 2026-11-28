import type { CommitOutcome } from '@shared/domain/store';
import type {
  PendingTransition,
  PersistedCacheData,
  PersistedConfig,
  PersistedScope,
} from '@shared/domain/store';
import type { SecretScope } from '@shared/domain/secret';
import type {
  CachePort,
  ConfigPort,
  FocusPort,
  PendingPort,
  ScopeStorePort,
  SecretPort,
} from '@main/azure/ports';

export function okOutcome(): CommitOutcome {
  return { persisted: true, stateWritten: true, mode: 'read-write' };
}

export class InMemorySecretPort implements SecretPort {
  readonly pats = new Map<string, string>();
  readonly saved: SecretScope[] = [];
  readonly deleted: SecretScope[] = [];
  failSave: Error | null = null;
  failRead: Error | null = null;

  readPat(scope: SecretScope): Promise<string | null> {
    if (this.failRead) {
      return Promise.reject(this.failRead);
    }
    return Promise.resolve(this.pats.get(scope.scopeKey) ?? null);
  }

  savePat(scope: SecretScope, pat: string): Promise<void> {
    if (this.failSave) {
      return Promise.reject(this.failSave);
    }
    this.pats.set(scope.scopeKey, pat);
    this.saved.push({ ...scope });
    return Promise.resolve();
  }

  deletePat(scope: SecretScope): Promise<boolean> {
    this.deleted.push({ ...scope });
    return Promise.resolve(this.pats.delete(scope.scopeKey));
  }
}

export class InMemoryCachePort implements CachePort {
  data: PersistedCacheData = { fetchedAtUtc: null, items: [] };
  failSave = false;

  read(): PersistedCacheData {
    return structuredClone(this.data);
  }

  save(data: PersistedCacheData): Promise<CommitOutcome> {
    if (this.failSave) {
      return Promise.resolve({
        persisted: false,
        stateWritten: false,
        mode: 'read-only',
      });
    }
    this.data = structuredClone(data);
    return Promise.resolve(okOutcome());
  }
}

export class InMemoryScopeStore implements ScopeStorePort {
  scope: PersistedScope | null = null;
  fail: Error | null = null;
  calls = 0;

  initialize(scope: PersistedScope): Promise<CommitOutcome> {
    this.calls += 1;
    if (this.fail) {
      return Promise.reject(this.fail);
    }
    this.scope = { ...scope };
    return Promise.resolve(okOutcome());
  }
}

export class InMemoryPendingPort implements PendingPort {
  pending: PendingTransition | null = null;
  failSave = false;

  read(): PendingTransition | null {
    return this.pending ? structuredClone(this.pending) : null;
  }

  save(pending: PendingTransition | null): Promise<CommitOutcome> {
    if (this.failSave) {
      return Promise.resolve({
        persisted: false,
        stateWritten: false,
        mode: 'read-only',
      });
    }
    this.pending = pending ? structuredClone(pending) : null;
    return Promise.resolve(okOutcome());
  }
}

export class FakeFocusPort implements FocusPort {
  workItemId: number | null = null;
  sessionId: string | null = null;

  currentWorkItemId(): number | null {
    return this.workItemId;
  }

  latestSessionId(): string | null {
    return this.sessionId;
  }
}

export class FakeConfigPort implements ConfigPort {
  config: PersistedConfig = { automationEnabled: true, globalShortcut: null, barAnchor: 'top' };

  automationEnabled(): boolean {
    return this.config.automationEnabled;
  }

  currentConfig(): PersistedConfig {
    return { ...this.config };
  }
}
