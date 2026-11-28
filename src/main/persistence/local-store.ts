import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Disposable, SessionRecord, StoreWarning } from '@shared/domain/focus';
import type {
  CachedWorkItem,
  CommitOutcome,
  FocusCommit,
  Notice,
  PendingTransition,
  PersistedCacheData,
  PersistedConfig,
  PersistedScope,
  PersistedState,
  StoreLoadResult,
  StoreStatus,
} from '@shared/domain/store';
import type { Clock, FocusStorePort, Logger } from '../focus/ports';
import { AtomicJsonFile, type ReadOutcome } from './atomic-json-file';
import { StoreError } from './errors';
import type { FileSystemPort } from './file-system';
import {
  capNotices,
  mergeSessions,
  normalizeScope,
  sortSessions,
  validateCache,
  validateSessions,
} from './invariants';
import {
  cacheDocSchema,
  CURRENT_SCHEMA_VERSION,
  noticeSchema,
  pendingTransitionSchema,
  persistedConfigSchema,
  sessionsDocSchema,
  stateDocSchema,
  type CacheDoc,
  type SessionsDoc,
  type StateDoc,
} from './schema';
import type { StorePaths } from './paths';
import { WriteQueue } from './write-queue';

export interface StoreLimits {
  maxStateBytes: number;
  maxSessionsBytes: number;
  maxCacheBytes: number;
  maxCacheItems: number;
  maxNotices: number;
  maxSessionDurationMs: number;
  maxSessionsWarn: number;
  renameRetries: number;
  renameRetryDelayMs: number;
  writeRetryBaseMs: number;
  writeRetryMaxMs: number;
  shutdownFlushTimeoutMs: number;
}

export const DEFAULT_STORE_LIMITS: StoreLimits = {
  maxStateBytes: 5 * 1024 * 1024,
  maxSessionsBytes: 64 * 1024 * 1024,
  maxCacheBytes: 8 * 1024 * 1024,
  maxCacheItems: 5000,
  maxNotices: 20,
  maxSessionDurationMs: 365 * 24 * 60 * 60 * 1000,
  maxSessionsWarn: 10_000,
  renameRetries: 3,
  renameRetryDelayMs: 50,
  writeRetryBaseMs: 30_000,
  writeRetryMaxMs: 300_000,
  shutdownFlushTimeoutMs: 2000,
};

export interface LocalStoreDeps {
  fs: FileSystemPort;
  clock: Clock;
  logger: Logger;
  paths: StorePaths;
  appVersion: string;
  exclusive: boolean;
  limits?: Partial<StoreLimits>;
}

type WriteResult = { ok: true } | { ok: false; warning: StoreWarning };

interface SessionsData {
  schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  scopeKey: string;
  sessions: SessionRecord[];
}

interface CacheData {
  schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  scopeKey: string;
  projectKey: string;
  fetchedAtUtc: string | null;
  items: CachedWorkItem[];
}

export class LocalStore implements FocusStorePort {
  private stateDoc: StateDoc;
  private sessionsDoc: SessionsData;
  private cacheDoc: CacheData;
  private statusValue: StoreStatus;
  private readonly limits: StoreLimits;
  private readonly queue = new WriteQueue();
  private readonly statusListeners = new Set<(status: StoreStatus) => void>();
  private readonly atoms: {
    state: AtomicJsonFile<StateDoc>;
    sessions: AtomicJsonFile<SessionsDoc>;
    cache: AtomicJsonFile<CacheDoc>;
  };
  private loaded = false;
  private closing = false;
  private closed = false;
  private retryAttempt = 0;
  private retryAtMono = 0;

  constructor(private readonly deps: LocalStoreDeps) {
    if (!deps.exclusive) {
      throw new StoreError('STORE_NOT_EXCLUSIVE', 'Instância única não confirmada.');
    }

    this.limits = { ...DEFAULT_STORE_LIMITS, ...deps.limits };
    const now = deps.clock.nowUtc();
    this.stateDoc = createEmptyState(now, deps.appVersion);
    this.sessionsDoc = createEmptySessions('');
    this.cacheDoc = createEmptyCache('', '');
    this.statusValue = {
      mode: 'read-write',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastErrorCode: null,
      retryAtUtc: null,
    };

    this.atoms = {
      state: new AtomicJsonFile({
        path: deps.paths.state,
        file: 'state',
        migrationFile: 'state',
        schema: stateDocSchema,
        currentVersion: CURRENT_SCHEMA_VERSION,
        maxBytes: this.limits.maxStateBytes,
        fs: deps.fs,
        clock: deps.clock,
        logger: deps.logger,
        quarantineDir: deps.paths.quarantineDir,
        renameRetries: this.limits.renameRetries,
        renameRetryDelayMs: this.limits.renameRetryDelayMs,
      }),
      sessions: new AtomicJsonFile({
        path: deps.paths.sessions,
        file: 'sessions',
        migrationFile: 'sessions',
        schema: sessionsDocSchema,
        currentVersion: CURRENT_SCHEMA_VERSION,
        maxBytes: this.limits.maxSessionsBytes,
        fs: deps.fs,
        clock: deps.clock,
        logger: deps.logger,
        quarantineDir: deps.paths.quarantineDir,
        renameRetries: this.limits.renameRetries,
        renameRetryDelayMs: this.limits.renameRetryDelayMs,
      }),
      cache: new AtomicJsonFile({
        path: deps.paths.cache,
        file: 'cache',
        migrationFile: 'cache',
        schema: cacheDocSchema,
        currentVersion: CURRENT_SCHEMA_VERSION,
        maxBytes: this.limits.maxCacheBytes,
        fs: deps.fs,
        clock: deps.clock,
        logger: deps.logger,
        quarantineDir: deps.paths.quarantineDir,
        renameRetries: this.limits.renameRetries,
        renameRetryDelayMs: this.limits.renameRetryDelayMs,
      }),
    };
  }

  async load(): Promise<StoreLoadResult> {
    if (this.loaded) {
      throw new StoreError('STORE_INVALID_ARGUMENT', 'O store já foi carregado.');
    }

    const startedAt = this.deps.clock.nowMonoMs();
    const warnings: StoreWarning[] = [];
    await this.cleanupTmpFiles();

    const stateOutcome = await this.readStateOutcome(warnings);
    const stateSource = sourceOf(stateOutcome);
    const expectedScopeKey = this.stateDoc.scope?.scopeKey ?? null;

    const sessionsOutcome = await this.readSessionsOutcome(warnings, expectedScopeKey);
    const sessionsSource = sourceOf(sessionsOutcome);
    const effectiveScopeKey = this.stateDoc.scope?.scopeKey || this.sessionsDoc.scopeKey || null;

    const cacheOutcome = await this.readCacheOutcome(warnings, effectiveScopeKey);
    const cacheSource = sourceOf(cacheOutcome);

    const merged = mergeSessions(this.sessionsDoc.sessions, this.stateDoc.pendingSessions);
    this.sessionsDoc = {
      ...this.sessionsDoc,
      sessions: sortSessions(merged.sessions),
    };

    if (this.stateDoc.pendingSessions.length > 0) {
      warnings.push(
        this.makeWarning(
          'STORE_OUTBOX_PENDING',
          'warn',
          'state',
          `${this.stateDoc.pendingSessions.length} sessão(ões) no outbox`,
        ),
      );
      this.deps.logger.warn('store.outbox.pending', {
        count: this.stateDoc.pendingSessions.length,
        oldestAtUtc: this.stateDoc.pendingSessions[0]?.startedAtUtc,
      });
    }

    if (this.sessionsDoc.sessions.length >= this.limits.maxSessionsWarn) {
      this.deps.logger.warn('store.sessions.growth', {
        count: this.sessionsDoc.sessions.length,
      });
    }

    this.loaded = true;
    const result: StoreLoadResult = {
      state: this.toPersistedState(),
      sessions: [...this.sessionsDoc.sessions],
      cache: this.toPersistedCacheData(),
      status: this.status(),
      warnings,
    };

    this.deps.logger.info('store.load.completed', {
      sourceState: stateSource,
      sourceSessions: sessionsSource,
      sourceCache: cacheSource,
      sessions: this.sessionsDoc.sessions.length,
      cacheItems: this.cacheDoc.items.length,
      mode: this.statusValue.mode,
      durationMs: this.deps.clock.nowMonoMs() - startedAt,
    });

    return result;
  }

  async commitFocus(change: FocusCommit): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      this.stateDoc.focus = change.focus ? structuredClone(change.focus) : null;
      const merged = mergeSessions(this.stateDoc.pendingSessions, change.appendSessions);
      this.stateDoc.pendingSessions = sortSessions(merged.sessions);
      this.touchState(this.stateDoc, change.reason === 'recovery' ? 'recovery' : 'focus');

      const stateWrite = await this.writeStateDoc(this.stateDoc, change.reason);
      if (!stateWrite.ok) {
        return this.outcome(false, false, stateWrite.warning);
      }

      if (this.stateDoc.pendingSessions.length === 0) {
        return this.outcome(true, true);
      }

      const scopeKey = this.currentScopeKey();
      if (!scopeKey) {
        return this.outcome(false, true, this.makeWarning('STORE_NO_SCOPE', 'warn', 'sessions'));
      }

      const sessions = sortSessions(
        mergeSessions(this.sessionsDoc.sessions, this.stateDoc.pendingSessions).sessions,
      );
      const sessionsWrite = await this.writeSessionsDoc({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey,
        sessions,
      });
      if (!sessionsWrite.ok) {
        return this.outcome(false, true, {
          ...sessionsWrite.warning,
          code: 'STORE_SESSIONS_APPEND_FAILED',
        });
      }

      this.sessionsDoc = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey,
        sessions,
      };
      this.stateDoc.pendingSessions = [];
      this.touchState(this.stateDoc, 'outbox');

      const clearWrite = await this.writeStateDoc(this.stateDoc, 'outbox');
      if (!clearWrite.ok) {
        return this.outcome(true, true, {
          ...clearWrite.warning,
          code: 'STORE_OUTBOX_CLEAR_FAILED',
        });
      }

      return this.outcome(true, true);
    });
  }

  async saveConfig(config: PersistedConfig): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      const parsedConfig = persistedConfigSchema.safeParse(config);
      if (!parsedConfig.success) {
        throw new StoreError('STORE_INVALID_ARGUMENT', 'Configuração inválida.');
      }
      const candidate: StateDoc = {
        ...this.stateDoc,
        config: structuredClone(parsedConfig.data),
      };
      this.touchState(candidate, 'config');

      const result = await this.writeStateDoc(candidate, 'config');
      if (!result.ok) {
        return this.outcome(false, false, result.warning);
      }

      this.stateDoc = candidate;
      return this.outcome(true, true);
    });
  }

  async saveCache(data: PersistedCacheData): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      const scope = this.stateDoc.scope;
      if (!scope) {
        throw new StoreError('STORE_NO_SCOPE', 'Cache sem escopo configurado.');
      }

      const validation = validateCache(data.items, this.limits.maxCacheItems);
      const warning = validation.tooManyInvalid
        ? this.makeWarning('STORE_CACHE_INVALID', 'warn', 'cache')
        : data.items.length > this.limits.maxCacheItems
          ? this.makeWarning('STORE_CACHE_TRUNCATED', 'warn', 'cache')
          : undefined;
      this.cacheDoc = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey: scope.scopeKey,
        projectKey: scope.projectKey,
        fetchedAtUtc: data.fetchedAtUtc,
        items: validation.tooManyInvalid ? [] : validation.items,
      };

      const result = await this.writeCacheDoc(this.cacheDoc);
      if (!result.ok) {
        return this.outcome(false, false, result.warning);
      }
      return this.outcome(true, true, warning);
    });
  }

  async savePendingTransition(transition: PendingTransition | null): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      let parsedTransition: PendingTransition | null = null;
      if (transition) {
        const parsed = pendingTransitionSchema.safeParse(transition);
        if (!parsed.success) {
          throw new StoreError('STORE_INVALID_ARGUMENT', 'Transição pendente inválida.');
        }
        parsedTransition = parsed.data;
      }
      this.stateDoc.pendingTransition = parsedTransition ? structuredClone(parsedTransition) : null;
      this.touchState(this.stateDoc, 'transition');

      const result = await this.writeStateDoc(this.stateDoc, 'transition');
      return result.ok ? this.outcome(true, true) : this.outcome(false, false, result.warning);
    });
  }

  async saveNotices(notices: readonly Notice[]): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      const parsedNotices: Notice[] = [];
      for (const notice of notices) {
        const parsed = noticeSchema.safeParse(notice);
        if (!parsed.success) {
          throw new StoreError('STORE_INVALID_ARGUMENT', 'Aviso inválido.');
        }
        parsedNotices.push(parsed.data);
      }
      this.stateDoc.notices = capNotices(parsedNotices, this.limits.maxNotices);
      this.touchState(this.stateDoc, 'notices');

      const result = await this.writeStateDoc(this.stateDoc, 'notices');
      if (!result.ok) {
        return this.outcome(false, false, result.warning);
      }
      return this.outcome(
        true,
        true,
        parsedNotices.length > this.limits.maxNotices
          ? this.makeWarning('STORE_NOTICES_TRUNCATED', 'warn', 'state')
          : undefined,
      );
    });
  }

  async flushOutbox(): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      if (this.stateDoc.pendingSessions.length === 0) {
        return this.outcome(true, true);
      }

      const scopeKey = this.currentScopeKey();
      if (!scopeKey) {
        return this.outcome(false, false, this.makeWarning('STORE_NO_SCOPE', 'warn', 'sessions'));
      }

      const merged = mergeSessions(this.sessionsDoc.sessions, this.stateDoc.pendingSessions);
      const appended = merged.sessions.length - this.sessionsDoc.sessions.length;
      const sessions = sortSessions(merged.sessions);
      const sessionsWrite = await this.writeSessionsDoc({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey,
        sessions,
      });
      if (!sessionsWrite.ok) {
        return this.outcome(false, false, {
          ...sessionsWrite.warning,
          code: 'STORE_SESSIONS_APPEND_FAILED',
        });
      }

      this.sessionsDoc = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey,
        sessions,
      };
      this.stateDoc.pendingSessions = [];
      this.touchState(this.stateDoc, 'outbox');

      const clearWrite = await this.writeStateDoc(this.stateDoc, 'outbox');
      if (!clearWrite.ok) {
        return this.outcome(true, true, {
          ...clearWrite.warning,
          code: 'STORE_OUTBOX_CLEAR_FAILED',
        });
      }

      this.deps.logger.info('store.outbox.flushed', {
        appended,
        duplicates: merged.duplicates,
        remaining: this.stateDoc.pendingSessions.length,
      });
      return this.outcome(true, true);
    });
  }

  async initialize(scope: PersistedScope, config: PersistedConfig): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      const normalized = normalizeScope(scope);
      const previousScopeKey =
        this.stateDoc.scope?.scopeKey || this.sessionsDoc.scopeKey || this.cacheDoc.scopeKey;

      if (previousScopeKey && previousScopeKey !== normalized.scopeKey) {
        try {
          await this.atoms.state.quarantineMain();
          await this.atoms.sessions.quarantineMain();
          await this.atoms.cache.quarantineMain();
        } catch (error) {
          const warning = this.enterReadOnly('STORE_QUARANTINE_FAILED', 'state', false);
          this.deps.logger.error('store.reset.failed', {
            code: error instanceof StoreError ? error.code : 'STORE_QUARANTINE_FAILED',
          });
          return this.outcome(false, false, warning);
        }

        const now = this.deps.clock.nowUtc();
        this.stateDoc = createEmptyState(now, this.deps.appVersion);
        this.stateDoc.scope = normalized;
        this.stateDoc.config = structuredClone(config);
        this.stateDoc.meta.lastWriter = 'init';
        this.sessionsDoc = createEmptySessions(normalized.scopeKey);
        this.cacheDoc = createEmptyCache(normalized.scopeKey, normalized.projectKey);

        const stateWrite = await this.writeStateDoc(this.stateDoc, 'init');
        if (!stateWrite.ok) {
          return this.outcome(false, false, stateWrite.warning);
        }
        const sessionsWrite = await this.writeSessionsDoc(this.sessionsDoc);
        if (!sessionsWrite.ok) {
          return this.outcome(false, true, sessionsWrite.warning);
        }
        const cacheWrite = await this.writeCacheDoc(this.cacheDoc);
        if (!cacheWrite.ok) {
          return this.outcome(false, true, cacheWrite.warning);
        }

        this.deps.logger.info('store.reset', {
          kind: 'organization',
          scopeKey: normalized.scopeKey,
        });
        return this.outcome(true, true);
      }

      const firstScope = !previousScopeKey;
      this.stateDoc.scope = normalized;
      this.stateDoc.config = structuredClone(config);
      this.stateDoc.focus = null;
      this.stateDoc.pendingTransition = null;
      this.stateDoc.meta.lastWriter = 'init';
      this.touchState(this.stateDoc, 'init');
      this.cacheDoc = createEmptyCache(normalized.scopeKey, normalized.projectKey);
      if (firstScope) {
        this.sessionsDoc = createEmptySessions(normalized.scopeKey);
      }

      const stateWrite = await this.writeStateDoc(this.stateDoc, 'init');
      if (!stateWrite.ok) {
        return this.outcome(false, false, stateWrite.warning);
      }

      if (firstScope) {
        const sessionsWrite = await this.writeSessionsDoc(this.sessionsDoc);
        if (!sessionsWrite.ok) {
          return this.outcome(false, true, sessionsWrite.warning);
        }
      }

      const cacheWrite = await this.writeCacheDoc(this.cacheDoc);
      if (!cacheWrite.ok) {
        return this.outcome(false, true, cacheWrite.warning);
      }

      this.deps.logger.info('store.reset', {
        kind: 'initialize',
        scopeKey: normalized.scopeKey,
      });
      return this.outcome(true, true);
    });
  }

  async changeProject(scope: PersistedScope): Promise<CommitOutcome> {
    return this.runWrite(async () => {
      const current = this.stateDoc.scope;
      if (!current) {
        throw new StoreError('STORE_NO_SCOPE', 'Nenhum escopo configurado.');
      }

      const normalized = normalizeScope(scope);
      if (normalized.scopeKey !== current.scopeKey) {
        throw new StoreError('STORE_INVALID_ARGUMENT', 'changeProject exige a mesma organização.');
      }

      this.stateDoc.scope = normalized;
      this.stateDoc.focus = null;
      this.stateDoc.pendingTransition = null;
      this.touchState(this.stateDoc, 'init');
      this.cacheDoc = createEmptyCache(normalized.scopeKey, normalized.projectKey);

      const stateWrite = await this.writeStateDoc(this.stateDoc, 'init');
      if (!stateWrite.ok) {
        return this.outcome(false, false, stateWrite.warning);
      }

      const cacheWrite = await this.writeCacheDoc(this.cacheDoc);
      if (!cacheWrite.ok) {
        return this.outcome(false, true, cacheWrite.warning);
      }

      this.deps.logger.info('store.reset', {
        kind: 'project',
        scopeKey: normalized.scopeKey,
      });
      return this.outcome(true, true);
    });
  }

  async flush(): Promise<void> {
    await this.queue.drain();
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }

    this.closing = true;
    const startedAt = this.deps.clock.nowMonoMs();
    const controller = new AbortController();
    const timeout = delay(this.limits.shutdownFlushTimeoutMs, undefined, {
      signal: controller.signal,
    }).catch(() => undefined);
    try {
      await Promise.race([this.queue.drain(), timeout]);
    } finally {
      controller.abort();
    }
    this.closed = true;
    this.queue.close();
    this.deps.logger.info('store.close', {
      durationMs: this.deps.clock.nowMonoMs() - startedAt,
      pendingWrites: 0,
    });
  }

  status(): StoreStatus {
    return { ...this.statusValue };
  }

  getCache(): PersistedCacheData {
    return {
      fetchedAtUtc: this.cacheDoc.fetchedAtUtc,
      items: structuredClone(this.cacheDoc.items),
    };
  }

  getPendingTransition(): PendingTransition | null {
    return this.stateDoc.pendingTransition
      ? structuredClone(this.stateDoc.pendingTransition)
      : null;
  }

  getConfig(): PersistedConfig {
    return structuredClone(this.stateDoc.config);
  }

  getScope(): PersistedScope | null {
    return this.stateDoc.scope ? structuredClone(this.stateDoc.scope) : null;
  }

  onStatusChange(listener: (status: StoreStatus) => void): Disposable {
    this.statusListeners.add(listener);
    return {
      dispose: () => {
        this.statusListeners.delete(listener);
      },
    };
  }

  private runWrite<T>(operation: () => Promise<T> | T): Promise<T> {
    if (this.closed || this.closing) {
      return Promise.reject(new StoreError('STORE_CLOSED', 'O store está fechado.'));
    }
    return this.queue.run(operation);
  }

  private async safeRead<T>(
    atom: AtomicJsonFile<T>,
    file: 'state' | 'sessions' | 'cache',
    warnings: StoreWarning[],
  ): Promise<ReadOutcome<T>> {
    try {
      return await atom.read();
    } catch (error) {
      const code = error instanceof StoreError ? error.code : 'STORE_READ_FAILED';
      warnings.push(this.enterReadOnly(code, file, false));
      return { kind: 'empty' };
    }
  }

  private async readStateOutcome(warnings: StoreWarning[]): Promise<ReadOutcome<StateDoc>> {
    const outcome = await this.safeRead(this.atoms.state, 'state', warnings);

    if (outcome.kind === 'ok') {
      this.stateDoc = outcome.value;
      this.repairStateScope();
      if (this.stateDoc.notices.length > this.limits.maxNotices) {
        this.stateDoc.notices = capNotices(this.stateDoc.notices, this.limits.maxNotices);
        warnings.push(
          this.makeWarning('STORE_INVARIANT_REPAIRED', 'warn', 'state', 'notices acima do limite'),
        );
      }
      if (outcome.source === 'backup') {
        warnings.push(this.makeWarning('STORE_BACKUP_RESTORED', 'warn', 'state'));
      }
      if (this.atoms.state.promotionFailed) {
        warnings.push(this.enterReadOnly('STORE_WRITE_FAILED', 'state', false));
      }
      return outcome;
    }

    if (outcome.kind === 'too-new') {
      warnings.push(this.enterReadOnly('STORE_SCHEMA_TOO_NEW', 'state', false));
    } else if (outcome.kind === 'too-large') {
      warnings.push(this.enterReadOnly('STORE_FILE_TOO_LARGE', 'state', false));
    } else if (outcome.kind === 'empty') {
      warnings.push(this.makeWarning('STORE_FILE_INVALID', 'warn', 'state'));
    }

    this.stateDoc = createEmptyState(this.deps.clock.nowUtc(), this.deps.appVersion);
    return outcome;
  }

  private async readSessionsOutcome(
    warnings: StoreWarning[],
    expectedScopeKey: string | null,
  ): Promise<ReadOutcome<SessionsDoc>> {
    const outcome = await this.safeRead(this.atoms.sessions, 'sessions', warnings);

    if (outcome.kind === 'ok') {
      let doc = outcome.value;
      let validation = validateSessions(doc.sessions);

      if (validation.tooManyInvalid) {
        const backup = await this.atoms.sessions.readBackup();
        if (backup.kind === 'ok') {
          doc = backup.value;
          validation = validateSessions(doc.sessions);
          warnings.push(
            this.makeWarning(
              'STORE_SESSIONS_PARTIALLY_INVALID',
              'warn',
              'sessions',
              'backup usado',
            ),
          );
        }
      }

      if (expectedScopeKey && doc.scopeKey !== expectedScopeKey) {
        try {
          await this.atoms.sessions.quarantineMain();
        } catch {
          warnings.push(this.enterReadOnly('STORE_QUARANTINE_FAILED', 'sessions', false));
          this.sessionsDoc = createEmptySessions(expectedScopeKey);
          return { kind: 'empty' };
        }
        warnings.push(
          this.makeWarning('STORE_SCOPE_MISMATCH', 'warn', 'sessions', 'scopeKey divergente'),
        );
        this.sessionsDoc = createEmptySessions(expectedScopeKey);
        return { kind: 'empty' };
      }

      this.sessionsDoc = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey: doc.scopeKey,
        sessions: validation.sessions,
      };

      if (validation.invalid > 0) {
        warnings.push(
          this.makeWarning(
            'STORE_SESSIONS_PARTIALLY_INVALID',
            'warn',
            'sessions',
            `${validation.invalid} inválida(s)`,
          ),
        );
      }
      if (validation.duplicates > 0) {
        warnings.push(
          this.makeWarning(
            'STORE_INVARIANT_REPAIRED',
            'warn',
            'sessions',
            `${validation.duplicates} duplicata(s)`,
          ),
        );
      }
      if (validation.wallClockAnomalies > 0) {
        warnings.push(
          this.makeWarning(
            'STORE_WALLCLOCK_ANOMALY',
            'warn',
            'sessions',
            `${validation.wallClockAnomalies} sessão(ões)`,
          ),
        );
      }
      if (outcome.source === 'backup') {
        warnings.push(this.makeWarning('STORE_BACKUP_RESTORED', 'warn', 'sessions'));
      }
      if (this.atoms.sessions.promotionFailed) {
        warnings.push(this.enterReadOnly('STORE_WRITE_FAILED', 'sessions', false));
      }
      return { kind: 'ok', value: this.sessionsDoc, source: outcome.source };
    }

    if (outcome.kind === 'too-new') {
      warnings.push(this.enterReadOnly('STORE_SCHEMA_TOO_NEW', 'sessions', false));
    } else if (outcome.kind === 'too-large') {
      warnings.push(this.enterReadOnly('STORE_FILE_TOO_LARGE', 'sessions', false));
    } else if (outcome.kind === 'empty') {
      warnings.push(this.makeWarning('STORE_FILE_INVALID', 'warn', 'sessions'));
    }

    this.sessionsDoc = createEmptySessions(expectedScopeKey ?? '');
    return outcome;
  }

  private async readCacheOutcome(
    warnings: StoreWarning[],
    effectiveScopeKey: string | null,
  ): Promise<ReadOutcome<CacheDoc>> {
    const outcome = await this.safeRead(this.atoms.cache, 'cache', warnings);

    if (outcome.kind === 'ok') {
      const scope = this.stateDoc.scope;
      const expectedProjectKey = scope?.projectKey ?? null;
      if (
        (effectiveScopeKey && outcome.value.scopeKey !== effectiveScopeKey) ||
        (expectedProjectKey && outcome.value.projectKey !== expectedProjectKey)
      ) {
        try {
          await this.atoms.cache.quarantineMain();
          warnings.push(
            this.makeWarning(
              'STORE_SCOPE_MISMATCH',
              'warn',
              'cache',
              'scopeKey/projectKey divergente',
            ),
          );
        } catch {
          warnings.push(this.enterReadOnly('STORE_QUARANTINE_FAILED', 'cache', false));
        }
        this.cacheDoc = createEmptyCache(effectiveScopeKey ?? '', expectedProjectKey ?? '');
        return { kind: 'empty' };
      }

      const validation = validateCache(outcome.value.items, this.limits.maxCacheItems);
      this.cacheDoc = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        scopeKey: outcome.value.scopeKey,
        projectKey: outcome.value.projectKey,
        fetchedAtUtc: outcome.value.fetchedAtUtc,
        items: validation.tooManyInvalid ? [] : validation.items,
      };

      if (validation.tooManyInvalid) {
        warnings.push(
          this.makeWarning(
            'STORE_CACHE_INVALID',
            'warn',
            'cache',
            'itens inválidos acima do limite',
          ),
        );
      } else if (validation.invalid > 0 || validation.duplicates > 0) {
        warnings.push(
          this.makeWarning(
            'STORE_INVARIANT_REPAIRED',
            'warn',
            'cache',
            `${validation.invalid + validation.duplicates} item(ns)`,
          ),
        );
      }
      if (outcome.source === 'backup') {
        warnings.push(this.makeWarning('STORE_BACKUP_RESTORED', 'warn', 'cache'));
      }
      if (this.atoms.cache.promotionFailed) {
        warnings.push(this.enterReadOnly('STORE_WRITE_FAILED', 'cache', false));
      }
      return { kind: 'ok', value: this.cacheDoc, source: outcome.source };
    }

    if (outcome.kind === 'too-new') {
      warnings.push(this.enterReadOnly('STORE_SCHEMA_TOO_NEW', 'cache', false));
    } else if (outcome.kind === 'too-large') {
      try {
        await this.atoms.cache.quarantineMain();
        warnings.push(this.makeWarning('STORE_FILE_TOO_LARGE', 'warn', 'cache'));
      } catch {
        warnings.push(this.enterReadOnly('STORE_QUARANTINE_FAILED', 'cache', false));
      }
    } else if (outcome.kind === 'empty') {
      warnings.push(this.makeWarning('STORE_FILE_INVALID', 'warn', 'cache'));
    }

    this.cacheDoc = createEmptyCache(
      effectiveScopeKey ?? '',
      this.stateDoc.scope?.projectKey ?? '',
    );
    return outcome;
  }

  private repairStateScope(): void {
    const scope = this.stateDoc.scope;
    if (!scope) {
      return;
    }
    const normalized = normalizeScope(scope);
    if (normalized.scopeKey !== scope.scopeKey || normalized.projectKey !== scope.projectKey) {
      this.stateDoc.scope = normalized;
      this.deps.logger.warn('store.invariant.repaired', {
        rule: 'scopeKey',
        count: 1,
      });
    }
  }

  private async writeStateDoc(doc: StateDoc, reason: string): Promise<WriteResult> {
    const gate = this.canWrite('state');
    if (!gate.ok) {
      return gate;
    }

    try {
      await this.atoms.state.write(doc, { reason });
      this.markWriteSuccess();
      return { ok: true };
    } catch (error) {
      return { ok: false, warning: this.handleWriteFailure(error, 'state') };
    }
  }

  private async writeSessionsDoc(doc: SessionsData): Promise<WriteResult> {
    if (!doc.scopeKey) {
      return {
        ok: false,
        warning: this.makeWarning('STORE_NO_SCOPE', 'warn', 'sessions'),
      };
    }
    const gate = this.canWrite('sessions');
    if (!gate.ok) {
      return gate;
    }

    try {
      await this.atoms.sessions.write(doc, { reason: 'sessions' });
      this.markWriteSuccess();
      return { ok: true };
    } catch (error) {
      return { ok: false, warning: this.handleWriteFailure(error, 'sessions') };
    }
  }

  private async writeCacheDoc(doc: CacheData): Promise<WriteResult> {
    if (!doc.scopeKey || !doc.projectKey) {
      return {
        ok: false,
        warning: this.makeWarning('STORE_NO_SCOPE', 'warn', 'cache'),
      };
    }
    const gate = this.canWrite('cache');
    if (!gate.ok) {
      return gate;
    }

    try {
      await this.atoms.cache.write(doc, { reason: 'cache' });
      this.markWriteSuccess();
      return { ok: true };
    } catch (error) {
      return { ok: false, warning: this.handleWriteFailure(error, 'cache') };
    }
  }

  private canWrite(file: 'state' | 'sessions' | 'cache'): WriteResult {
    if (this.closed || this.closing) {
      throw new StoreError('STORE_CLOSED', 'O store está fechado.');
    }
    if (this.statusValue.mode === 'read-write') {
      return { ok: true };
    }
    if (this.retryAtMono > 0 && this.deps.clock.nowMonoMs() >= this.retryAtMono) {
      return { ok: true };
    }
    return {
      ok: false,
      warning: this.makeWarning('STORE_READ_ONLY', 'warn', file),
    };
  }

  private handleWriteFailure(error: unknown, file: 'state' | 'sessions' | 'cache'): StoreWarning {
    const code = error instanceof StoreError ? error.code : 'STORE_WRITE_FAILED';
    const retryable = code === 'STORE_WRITE_FAILED' || code === 'STORE_READ_FAILED';
    return this.enterReadOnly(code, file, retryable);
  }

  private enterReadOnly(
    code: string,
    file: 'state' | 'sessions' | 'cache',
    retryable: boolean,
  ): StoreWarning {
    if (retryable) {
      this.retryAttempt += 1;
      const waitMs = Math.min(
        this.limits.writeRetryBaseMs * 2 ** (this.retryAttempt - 1),
        this.limits.writeRetryMaxMs,
      );
      this.retryAtMono = this.deps.clock.nowMonoMs() + waitMs;
      this.statusValue = {
        mode: 'read-only',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        lastErrorCode: code,
        retryAtUtc: new Date(Date.parse(this.deps.clock.nowUtc()) + waitMs).toISOString(),
      };
    } else {
      this.retryAttempt = 0;
      this.retryAtMono = 0;
      this.statusValue = {
        mode: 'read-only',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        lastErrorCode: code,
        retryAtUtc: null,
      };
    }

    this.deps.logger.error('store.write.failed', {
      file,
      code,
      attempt: this.retryAttempt,
      retryAtUtc: this.statusValue.retryAtUtc,
    });
    this.notifyStatus();
    return this.makeWarning(code, 'error', file);
  }

  private markWriteSuccess(): void {
    this.retryAttempt = 0;
    this.retryAtMono = 0;
    if (this.statusValue.mode === 'read-only') {
      this.statusValue = {
        mode: 'read-write',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        lastErrorCode: null,
        retryAtUtc: null,
      };
      this.notifyStatus();
      this.deps.logger.warn('store.mode.changed', {
        mode: 'read-write',
        cause: 'write-success',
      });
    }
  }

  private notifyStatus(): void {
    const snapshot = this.status();
    for (const listener of [...this.statusListeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        this.deps.logger.error('store.status.listener.failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private touchState(doc: StateDoc, lastWriter: StateDoc['meta']['lastWriter']): void {
    doc.meta.updatedAtUtc = this.deps.clock.nowUtc();
    doc.meta.lastWriter = lastWriter;
  }

  private currentScopeKey(): string {
    return this.stateDoc.scope?.scopeKey || this.sessionsDoc.scopeKey || this.cacheDoc.scopeKey;
  }

  private outcome(
    persisted: boolean,
    stateWritten: boolean,
    warning?: StoreWarning,
  ): CommitOutcome {
    return {
      persisted,
      stateWritten,
      mode: this.statusValue.mode,
      warning,
    };
  }

  private makeWarning(
    code: string,
    severity: StoreWarning['severity'],
    file?: StoreWarning['file'],
    detail?: string,
  ): StoreWarning {
    return {
      code,
      severity,
      atUtc: this.deps.clock.nowUtc(),
      file,
      detail,
    };
  }

  private toPersistedState(): PersistedState {
    return structuredClone({
      meta: this.stateDoc.meta,
      scope: this.stateDoc.scope,
      config: this.stateDoc.config,
      focus: this.stateDoc.focus,
      pendingTransition: this.stateDoc.pendingTransition,
      notices: this.stateDoc.notices,
    });
  }

  private toPersistedCacheData(): PersistedCacheData {
    return structuredClone({
      fetchedAtUtc: this.cacheDoc.fetchedAtUtc,
      items: this.cacheDoc.items,
    });
  }

  private async cleanupTmpFiles(): Promise<void> {
    try {
      const entries = await this.deps.fs.readdir(this.deps.paths.dataDir);
      const prefixes = [
        basename(this.deps.paths.state),
        basename(this.deps.paths.sessions),
        basename(this.deps.paths.cache),
      ];
      for (const entry of entries) {
        if (entry.endsWith('.tmp') && prefixes.some((prefix) => entry.startsWith(`${prefix}.`))) {
          await this.deps.fs.unlink(`${this.deps.paths.dataDir}/${entry}`).catch(() => undefined);
        }
      }
    } catch {
      // diretório ainda não existe
    }
  }
}

function createEmptyState(now: string, appVersion: string): StateDoc {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: {
      appVersion,
      createdAtUtc: now,
      updatedAtUtc: now,
      lastWriter: 'init',
    },
    scope: null,
    config: { automationEnabled: true, globalShortcut: null, barAnchor: 'top' },
    focus: null,
    pendingTransition: null,
    notices: [],
    pendingSessions: [],
  };
}

function createEmptySessions(scopeKey: string): SessionsData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    scopeKey,
    sessions: [],
  };
}

function createEmptyCache(scopeKey: string, projectKey: string): CacheData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    scopeKey,
    projectKey,
    fetchedAtUtc: null,
    items: [],
  };
}

function sourceOf<T>(outcome: ReadOutcome<T>): string {
  if (outcome.kind === 'ok') {
    return outcome.source;
  }
  return outcome.kind;
}
