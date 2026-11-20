import type { ConnectionStatus, ConnectionView } from '@shared/domain/ado';
import type { PersistedScope } from '@shared/domain/store';
import type { Clock } from '@shared/contracts/time';
import { buildAdoUrls, type AdoEndpoint, type AdoUrlOptions, type AdoUrls } from './ado-urls';
import { AdoError, ensureOk, errorMessage } from './errors';
import { authorizationHeader, type HttpClient, type HttpResponse } from './http-client';

export interface AdoRequest {
  method: 'GET' | 'POST' | 'PATCH';
  endpoint: AdoEndpoint;
  body?: string;
  contentType?: string;
}

export interface ConnectionManagerOptions {
  client: HttpClient;
  clock: Clock;
  urls: AdoUrlOptions;
  timeoutMs: number;
  maxBytes: number;
  retryAfterMaxMs: number;
  userAgent: string;
}

export class ConnectionManager {
  private status: ConnectionStatus = 'disconnected';
  private scope: PersistedScope | null = null;
  private pat: string | null = null;
  private urls: AdoUrls | null = null;
  private lastRefreshAtUtc: string | null = null;
  private nextRefreshAllowedAtUtc: string | null = null;
  private lastErrorCode: string | null = null;

  constructor(private readonly options: ConnectionManagerOptions) {}

  setValidating(): void {
    this.status = 'validating';
    this.lastErrorCode = null;
  }

  activate(scope: PersistedScope, pat: string): void {
    this.scope = { ...scope };
    this.pat = pat;
    this.urls = buildAdoUrls(scope, this.options.urls);
    this.status = 'connected';
    this.lastErrorCode = null;
  }

  mark(status: ConnectionStatus, code?: string): void {
    this.status = status;
    this.lastErrorCode = code ?? null;

    if (status === 'expired' || status === 'missing-secret') {
      this.pat = null;
      this.urls = null;
    }
    if (status === 'disconnected') {
      this.scope = null;
      this.pat = null;
      this.urls = null;
    }
  }

  setRefreshTimes(lastRefreshAtUtc: string | null, nextAllowedAtUtc: string | null): void {
    this.lastRefreshAtUtc = lastRefreshAtUtc;
    this.nextRefreshAllowedAtUtc = nextAllowedAtUtc;
  }

  deactivate(): void {
    this.mark('disconnected');
    this.lastRefreshAtUtc = null;
    this.nextRefreshAllowedAtUtc = null;
  }

  hasPat(): boolean {
    return this.pat !== null;
  }

  currentPat(): string | null {
    return this.pat;
  }

  currentScope(): PersistedScope | null {
    return this.scope ? { ...this.scope } : null;
  }

  requireUrls(): AdoUrls {
    if (!this.urls) {
      throw new AdoError('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
    }
    return this.urls;
  }

  lastError(): string | null {
    return this.lastErrorCode;
  }

  view(): ConnectionView {
    return {
      status: this.status,
      lastRefreshAtUtc: this.lastRefreshAtUtc,
      nextRefreshAllowedAtUtc: this.nextRefreshAllowedAtUtc,
    };
  }

  async request<T>(request: AdoRequest): Promise<HttpResponse<T>> {
    if (!this.pat) {
      throw new AdoError('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
    }
    return this.send<T>(this.pat, request);
  }

  async requestWith<T>(pat: string, request: AdoRequest): Promise<HttpResponse<T>> {
    return this.send<T>(pat, request);
  }

  ensureOk<T>(response: HttpResponse<T>): void {
    ensureOk(response, {
      nowUtc: this.options.clock.nowUtc(),
      maxRetryAfterMs: this.options.retryAfterMaxMs,
    });
  }

  private async send<T>(pat: string, request: AdoRequest): Promise<HttpResponse<T>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': this.options.userAgent,
      Authorization: authorizationHeader(pat),
    };
    if (request.contentType) {
      headers['Content-Type'] = request.contentType;
    }

    return this.options.client.request<T>({
      method: request.method,
      url: request.endpoint.url,
      route: request.endpoint.route,
      headers,
      body: request.body,
      timeoutMs: this.options.timeoutMs,
      maxBytes: this.options.maxBytes,
    });
  }
}
