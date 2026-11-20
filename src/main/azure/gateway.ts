import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type {
  AdoWarning,
  CacheView,
  ConnectInput,
  ConnectResult,
  DetailsResult,
  InteractionReason,
  RefreshReason,
  RefreshResult,
  WorkItemSummary,
} from '@shared/domain/ado';
import type { SessionStartedEvent } from '@shared/domain/focus';
import type { SecretScope } from '@shared/domain/secret';
import type { PersistedScope } from '@shared/domain/store';
import { normalizePat } from '../secrets/secret-store';
import {
  buildAdoUrls,
  validateOrganization,
  validateProject,
  validateWorkItemId,
  type AdoUrlOptions,
} from './ado-urls';
import type { AdoConfig } from './config';
import { ConnectionManager } from './connection';
import { DetailsService, parseDetailsBody } from './details';
import { AdoError, errorMessage, warning, warningForError } from './errors';
import type { HttpClient } from './http-client';
import type {
  CachePort,
  ConfigPort,
  FocusPort,
  PendingPort,
  ScopeStorePort,
  SecretPort,
} from './ports';
import { cacheRefreshResult, RefreshCoordinator } from './refresh-policy';
import { parseStates, resolveCategory, StateCategoryResolver, type StateEntry } from './states';
import { TransitionService } from './transition';
import { toSummary, WorkItemService } from './work-items';
import { VALIDATION_WIQL, WiqlService } from './wiql';

const CACHE_STALE_MS = 24 * 60 * 60 * 1000;

export interface AzureDevOpsGatewayOptions {
  client: HttpClient;
  secret: SecretPort;
  cache: CachePort;
  scopeStore: ScopeStorePort;
  pending: PendingPort;
  focus: FocusPort;
  config: ConfigPort;
  logger: Logger;
  clock: Clock;
  ado: AdoConfig;
}

export class AzureDevOpsGateway {
  private readonly connection: ConnectionManager;
  private readonly wiql: WiqlService;
  private readonly workItems: WorkItemService;
  private readonly states: StateCategoryResolver;
  private readonly details: DetailsService;
  private readonly transitions: TransitionService;
  private readonly refresh: RefreshCoordinator;
  private readonly urlOptions: AdoUrlOptions;
  private stateListener: (() => void) | null = null;

  constructor(private readonly options: AzureDevOpsGatewayOptions) {
    this.urlOptions = {
      baseUrl: options.ado.baseUrl,
      apiVersion: options.ado.apiVersion,
    };
    this.connection = new ConnectionManager({
      client: options.client,
      clock: options.clock,
      urls: this.urlOptions,
      timeoutMs: options.ado.timeoutMs,
      maxBytes: options.ado.maxResponseBytes,
      retryAfterMaxMs: options.ado.retryAfterMaxMs,
      userAgent: options.ado.userAgent,
    });
    this.wiql = new WiqlService(this.connection, options.logger, options.ado.maxItems);
    this.workItems = new WorkItemService(
      this.connection,
      options.logger,
      options.ado.batchSize,
      options.ado.maxItems,
    );
    this.states = new StateCategoryResolver({
      fetch: (type) => this.fetchStates(type),
      logger: options.logger,
      clock: options.clock,
      ttlMs: options.ado.statesTtlMs,
    });
    this.details = new DetailsService({
      fetch: (workItemId) => this.fetchDetails(workItemId),
      logger: options.logger,
      clock: options.clock,
      ttlMs: options.ado.detailsTtlMs,
      maxItems: options.ado.detailsCacheItems,
      maxChars: options.ado.maxDetailsChars,
    });
    this.transitions = new TransitionService({
      connection: this.connection,
      workItems: this.workItems,
      states: this.states,
      pending: options.pending,
      cache: options.cache,
      focus: options.focus,
      config: options.config,
      logger: options.logger,
      clock: options.clock,
      queueMax: options.ado.transitionQueueMax,
      onChange: () => this.notifyState(),
    });
    this.refresh = new RefreshCoordinator({
      connection: this.connection,
      logger: options.logger,
      clock: options.clock,
      minIntervalMs: options.ado.refreshMinIntervalMs,
      cache: () => this.getCache(),
      fetchAndCommit: (reason) => this.fetchAndCommit(reason),
      onError: (error) => this.onRefreshError(error),
    });
  }

  async connect(input: ConnectInput): Promise<ConnectResult> {
    const startedAt = this.options.clock.nowMonoMs();
    const commandId = input.commandId || 'unknown';
    const scope = this.normalizeScope(input.organization, input.project);
    const pat = this.validatePat(input.pat);
    const scopeKey = scope.scopeKey;

    this.options.logger.info('ado.connect.started', { scopeKey, commandId });
    this.connection.setValidating();

    try {
      await this.validateConnection(scope, pat);
    } catch (error) {
      const adoError = this.toAdoError(error);
      this.connection.mark('disconnected', adoError.code);
      this.options.logger.warn('ado.connect.failed', {
        scopeKey,
        code: adoError.code,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      throw adoError;
    }

    const secretScope = toSecretScope(scope);
    try {
      await this.options.secret.savePat(secretScope, pat);
    } catch (error) {
      this.connection.mark('disconnected');
      this.options.logger.warn('ado.connect.failed', {
        scopeKey,
        code: this.codeOf(error),
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      throw error;
    }

    const sameScope = this.isSameScope(scope);
    if (!sameScope) {
      try {
        await this.options.scopeStore.initialize(scope, this.options.config.currentConfig());
      } catch (error) {
        await this.options.secret.deletePat(secretScope).catch(() => false);
        this.connection.mark('disconnected');
        this.options.logger.warn('ado.connect.failed', {
          scopeKey,
          code: this.codeOf(error),
          durationMs: this.options.clock.nowMonoMs() - startedAt,
        });
        throw error;
      }
    }

    await this.activateScope(scope, pat, sameScope);
    const refresh = await this.refresh.refresh('connect');

    this.options.logger.info('ado.connect.succeeded', {
      scopeKey,
      durationMs: this.options.clock.nowMonoMs() - startedAt,
      commandId,
    });
    this.notifyState();

    return {
      connected: true,
      connection: this.connection.view(),
      refresh,
      warning: refresh.warnings[0],
    };
  }

  async renewPat(input: ConnectInput): Promise<ConnectResult> {
    const current = this.connection.currentScope();
    if (!current) {
      return this.connect(input);
    }

    const scope = this.normalizeScope(input.organization, input.project);
    if (scope.scopeKey !== current.scopeKey) {
      throw new AdoError('ADO_INVALID_INPUT', 'Use connect para trocar de organização.', false);
    }
    if (scope.projectKey !== current.projectKey) {
      return this.connect(input);
    }

    const startedAt = this.options.clock.nowMonoMs();
    const commandId = input.commandId || 'unknown';
    const pat = this.validatePat(input.pat);
    this.options.logger.info('ado.connect.started', {
      scopeKey: scope.scopeKey,
      commandId,
    });
    this.connection.setValidating();

    try {
      await this.validateConnection(scope, pat);
    } catch (error) {
      const adoError = this.toAdoError(error);
      this.connection.mark('disconnected', adoError.code);
      this.options.logger.warn('ado.connect.failed', {
        scopeKey: scope.scopeKey,
        code: adoError.code,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      throw adoError;
    }

    try {
      await this.options.secret.savePat(toSecretScope(scope), pat);
    } catch (error) {
      this.connection.mark('disconnected');
      this.options.logger.warn('ado.connect.failed', {
        scopeKey: scope.scopeKey,
        code: this.codeOf(error),
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      throw error;
    }

    this.connection.activate(scope, pat);
    const data = this.options.cache.read();
    this.workItems.load(data.items, data.fetchedAtUtc);
    this.connection.setRefreshTimes(data.fetchedAtUtc, null);
    await this.clearPending();
    this.transitions.reloadPending();
    void this.transitions.onUserInteraction('retry').catch(() => undefined);

    const refresh = await this.refresh.refresh('connect');
    this.options.logger.info('ado.connect.succeeded', {
      scopeKey: scope.scopeKey,
      durationMs: this.options.clock.nowMonoMs() - startedAt,
      commandId,
    });
    this.notifyState();

    return {
      connected: true,
      connection: this.connection.view(),
      refresh,
      warning: refresh.warnings[0],
    };
  }

  async activate(scope: PersistedScope): Promise<void> {
    let pat: string | null;
    try {
      pat = await this.options.secret.readPat(toSecretScope(scope));
    } catch {
      this.connection.mark('missing-secret', 'ADO_MISSING_SECRET');
      this.options.logger.warn('ado.auth.missing_secret', { scopeKey: scope.scopeKey });
      this.loadCache();
      this.notifyState();
      return;
    }

    if (!pat) {
      this.connection.mark('missing-secret', 'ADO_MISSING_SECRET');
      this.options.logger.warn('ado.auth.missing_secret', { scopeKey: scope.scopeKey });
      this.loadCache();
      this.notifyState();
      return;
    }

    this.connection.activate(scope, pat);
    this.loadCache();
    this.transitions.reloadPending();
    this.notifyState();
    void this.refresh.refresh('startup').catch(() => undefined);
  }

  async deactivate(): Promise<void> {
    this.connection.deactivate();
    this.workItems.load([], null);
    await this.clearPending();
    this.transitions.reloadPending();
    this.notifyState();
  }

  hasPat(): boolean {
    return this.connection.hasPat();
  }

  setStateListener(listener: () => void): void {
    this.stateListener = listener;
  }

  getConnection() {
    return this.connection.view();
  }

  getCache(): CacheView {
    const fetchedAtUtc = this.workItems.fetchedAt();
    const stale = fetchedAtUtc
      ? Date.parse(this.options.clock.nowUtc()) - Date.parse(fetchedAtUtc) > CACHE_STALE_MS
      : false;
    return {
      fetchedAtUtc,
      stale,
      items: this.workItems.items(),
    };
  }

  refreshCache(reason: RefreshReason): Promise<RefreshResult> {
    return this.refresh.refresh(reason);
  }

  async getDetails(workItemId: number): Promise<DetailsResult> {
    try {
      validateWorkItemId(workItemId);
    } catch (error) {
      const adoError = this.toAdoError(error);
      return {
        details: null,
        source: 'network',
        stale: false,
        warning: warningForError(adoError, 'none'),
      };
    }
    return this.details.get(workItemId);
  }

  onFocusStarted(event: SessionStartedEvent): void {
    this.transitions.onFocusStarted(event);
  }

  async onUserInteraction(reason: InteractionReason): Promise<void> {
    await this.transitions.onUserInteraction(reason);
  }

  async shutdown(): Promise<void> {
    await Promise.all([this.transitions.shutdown(), this.refresh.shutdown()]);
    this.connection.deactivate();
    this.notifyState();
  }

  private async validateConnection(scope: PersistedScope, pat: string): Promise<void> {
    const urls = buildAdoUrls(scope, this.urlOptions);
    const response = await this.connection.requestWith(pat, {
      method: 'POST',
      endpoint: urls.wiql,
      body: JSON.stringify({ query: VALIDATION_WIQL }),
      contentType: 'application/json',
    });
    this.connection.ensureOk(response);
  }

  private async activateScope(
    scope: PersistedScope,
    pat: string,
    sameScope: boolean,
  ): Promise<void> {
    this.connection.activate(scope, pat);
    const data = this.options.cache.read();
    this.workItems.load(data.items, data.fetchedAtUtc);
    this.connection.setRefreshTimes(data.fetchedAtUtc, null);
    await this.clearPending();
    this.transitions.reloadPending();

    if (sameScope) {
      void this.transitions.onUserInteraction('retry').catch(() => undefined);
    }
  }

  private loadCache(): void {
    const data = this.options.cache.read();
    this.workItems.load(data.items, data.fetchedAtUtc);
    this.connection.setRefreshTimes(data.fetchedAtUtc, null);
  }

  private async fetchStates(type: string): Promise<StateEntry[]> {
    const urls = this.connection.requireUrls();
    const response = await this.connection.request<unknown>({
      method: 'GET',
      endpoint: urls.states(type),
    });
    try {
      this.connection.ensureOk(response);
    } catch (error) {
      this.handleAuthError(error);
      throw error;
    }
    return parseStates(response.body);
  }

  private async fetchDetails(
    workItemId: number,
  ): Promise<{ descriptionHtml: string; acceptanceHtml: string }> {
    const urls = this.connection.requireUrls();
    const response = await this.connection.request<unknown>({
      method: 'GET',
      endpoint: urls.details(workItemId),
    });
    try {
      this.connection.ensureOk(response);
    } catch (error) {
      this.handleAuthError(error);
      throw error;
    }
    return parseDetailsBody(response.body);
  }

  private async fetchAndCommit(reason: RefreshReason): Promise<RefreshResult> {
    const startedAt = this.options.clock.nowMonoMs();
    const generation = this.workItems.generation();
    const activeScopeKey = this.connection.currentScope()?.scopeKey;
    const wiqlResult = await this.wiql.fetchAssignedIds();
    const batch =
      wiqlResult.ids.length > 0
        ? await this.workItems.fetchByIds(wiqlResult.ids)
        : { items: [], omitted: 0, invalid: 0 };

    if (batch.items.length === 0 && batch.invalid > 0) {
      throw new AdoError('ADO_INVALID_RESPONSE', errorMessage('ADO_INVALID_RESPONSE'), true);
    }

    const types = [...new Set(batch.items.map((item) => item.workItemType))];
    const statesByType = new Map<string, readonly StateEntry[]>();
    let staleStates = false;
    for (const type of types) {
      const loaded = await this.states.load(type);
      statesByType.set(type, loaded.states);
      staleStates = staleStates || loaded.stale;
    }

    if (this.workItems.generation() !== generation) {
      this.options.logger.debug('ado.refresh.skipped', {
        reason,
        why: 'generation',
      });
      return cacheRefreshResult(this.getCache());
    }

    if (!activeScopeKey || this.connection.currentScope()?.scopeKey !== activeScopeKey) {
      this.options.logger.debug('ado.refresh.skipped', {
        reason,
        why: 'scope-changed',
      });
      return cacheRefreshResult(this.getCache());
    }

    const urls = this.connection.requireUrls();
    const items: WorkItemSummary[] = [];
    let unknown = 0;
    for (const raw of batch.items) {
      const category = resolveCategory(statesByType.get(raw.workItemType) ?? [], raw.state);
      if (category === 'Completed' || category === 'Removed') {
        continue;
      }
      if (category === 'Unknown') {
        unknown += 1;
      }
      items.push(toSummary(raw, category, urls));
    }

    const fetchedAtUtc = this.options.clock.nowUtc();
    this.workItems.replace(items, fetchedAtUtc);

    const warnings: AdoWarning[] = [];
    if (wiqlResult.truncated) {
      warnings.push(warning('ADO_ITEM_LIMIT', errorMessage('ADO_ITEM_LIMIT'), 'none'));
    }
    if (staleStates) {
      warnings.push(
        warning('ADO_STATES_STALE', 'Os estados do tipo estão desatualizados.', 'none'),
      );
    }
    if (unknown > 0) {
      warnings.push(
        warning('ADO_UNKNOWN_STATE', errorMessage('ADO_UNKNOWN_STATE'), 'none', 'info'),
      );
    }
    if (batch.invalid > 0) {
      warnings.push(
        warning(
          'ADO_INVALID_RESPONSE',
          'Alguns work items foram descartados por resposta inválida.',
          'none',
        ),
      );
    }

    let cachePersisted: boolean;
    try {
      const outcome = await this.options.cache.save({ fetchedAtUtc, items });
      cachePersisted = outcome.persisted;
    } catch {
      cachePersisted = false;
    }
    if (!cachePersisted) {
      warnings.push(
        warning('ADO_CACHE_SAVE_FAILED', 'Não foi possível salvar o cache local.', 'retry'),
      );
    }

    this.options.logger.info('ado.refresh.succeeded', {
      items: items.length,
      durationMs: this.options.clock.nowMonoMs() - startedAt,
      statesCalls: types.length,
    });
    this.notifyState();

    return {
      source: 'network',
      items,
      fetchedAtUtc,
      stale: false,
      warnings,
    };
  }

  private onRefreshError(error: unknown): RefreshResult {
    const adoError = this.toAdoError(error);
    this.handleAuthError(adoError);

    const status = this.connection.view().status;
    if (
      adoError.code !== 'ADO_UNAUTHORIZED' &&
      adoError.code !== 'ADO_FORBIDDEN' &&
      status !== 'expired' &&
      status !== 'forbidden'
    ) {
      this.connection.mark('offline', adoError.code);
    }

    const action =
      adoError.code === 'ADO_UNAUTHORIZED'
        ? 'renew-pat'
        : adoError.code === 'ADO_FORBIDDEN'
          ? 'open-settings'
          : adoError.code === 'ADO_NOT_CONNECTED'
            ? 'reconnect'
            : 'retry';

    this.notifyState();
    return cacheRefreshResult(this.getCache(), warningForError(adoError, action));
  }

  private handleAuthError(error: unknown): void {
    if (!(error instanceof AdoError)) {
      return;
    }
    const scopeKey = this.connection.currentScope()?.scopeKey;
    if (error.code === 'ADO_UNAUTHORIZED') {
      this.connection.mark('expired', error.code);
      this.options.logger.warn('ado.auth.expired', { scopeKey });
      this.notifyState();
    } else if (error.code === 'ADO_FORBIDDEN') {
      this.connection.mark('forbidden', error.code);
      this.options.logger.warn('ado.auth.forbidden', { scopeKey });
      this.notifyState();
    }
  }

  private async clearPending(): Promise<void> {
    try {
      await this.options.pending.save(null);
    } catch {
      this.options.logger.warn('ado.transition.pending_save_failed', {
        code: 'STORE_WRITE_FAILED',
      });
    }
  }

  private normalizeScope(organization: string, project: string): PersistedScope {
    const normalizedOrganization = validateOrganization(organization);
    const normalizedProject = validateProject(project);
    return {
      organization: normalizedOrganization,
      project: normalizedProject,
      scopeKey: normalizedOrganization.toLowerCase(),
      projectKey: normalizedProject.toLowerCase(),
    };
  }

  private validatePat(pat: string): string {
    try {
      return normalizePat(pat);
    } catch {
      throw new AdoError('ADO_INVALID_INPUT', 'Dados de conexão inválidos.', false);
    }
  }

  private isSameScope(scope: PersistedScope): boolean {
    const current = this.connection.currentScope();
    return (
      current !== null &&
      current.scopeKey === scope.scopeKey &&
      current.projectKey === scope.projectKey
    );
  }

  private toAdoError(error: unknown): AdoError {
    if (error instanceof AdoError) {
      return error;
    }
    return new AdoError('ADO_INVALID_RESPONSE', errorMessage('ADO_INVALID_RESPONSE'), true);
  }

  private codeOf(error: unknown): string {
    if (error instanceof AdoError) {
      return error.code;
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof (error as { code?: unknown }).code === 'string'
    ) {
      return (error as { code: string }).code;
    }
    return 'ERROR';
  }

  private notifyState(): void {
    try {
      this.stateListener?.();
    } catch {
      // A publicação de estado nunca derruba uma operação de domínio.
    }
  }
}

function toSecretScope(scope: PersistedScope): SecretScope {
  return { organization: scope.organization, scopeKey: scope.scopeKey };
}
