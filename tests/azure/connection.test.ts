import { describe, expect, it } from 'vitest';
import type { PersistedScope } from '@shared/domain/store';
import { ConnectionManager } from '@main/azure/connection';
import { FakeClock } from '../focus/helpers/fake-clock';
import { FakeHttpClient } from './helpers/fake-http-client';

const SCOPE: PersistedScope = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};

function createManager(): { manager: ConnectionManager; client: FakeHttpClient } {
  const client = new FakeHttpClient();
  client.on('/wit/wiql', { body: { workItems: [] } });
  const manager = new ConnectionManager({
    client,
    clock: new FakeClock(),
    urls: { baseUrl: 'https://dev.azure.com', apiVersion: '7.1' },
    timeoutMs: 1000,
    maxBytes: 1024,
    retryAfterMaxMs: 5000,
    userAgent: 'AWA/test',
  });
  return { manager, client };
}

describe('ConnectionManager', () => {
  it('requires an active connection', async () => {
    const { manager } = createManager();

    expect(manager.hasPat()).toBe(false);
    expect(manager.view().status).toBe('disconnected');
    expect(() => manager.requireUrls()).toThrow(
      expect.objectContaining({ code: 'ADO_NOT_CONNECTED' }),
    );
    await expect(
      manager.request({ method: 'GET', endpoint: { url: 'https://x', route: '/x' } }),
    ).rejects.toMatchObject({ code: 'ADO_NOT_CONNECTED' });
  });

  it('adds the auth and user-agent headers to requests', async () => {
    const { manager, client } = createManager();
    manager.activate(SCOPE, 'pat-value');

    const urls = manager.requireUrls();
    const response = await manager.request({
      method: 'POST',
      endpoint: urls.wiql,
      body: '{"query":"x"}',
      contentType: 'application/json',
    });

    expect(response.status).toBe(200);
    const request = client.requests[0];
    expect(request?.headers).toMatchObject({
      Accept: 'application/json',
      'User-Agent': 'AWA/test',
      'Content-Type': 'application/json',
    });
    expect(
      Buffer.from(
        (request?.headers?.['Authorization'] ?? '').slice('Basic '.length),
        'base64',
      ).toString('utf8'),
    ).toBe(':pat-value');
  });

  it('supports a temporary PAT for validation', async () => {
    const { manager, client } = createManager();
    const endpoint = {
      url: 'https://dev.azure.com/Contoso/Portal/_apis/wit/wiql?api-version=7.1',
      route: '/wit/wiql',
    };
    await manager.requestWith('temporary', { method: 'POST', endpoint });
    expect(client.requests[0]?.headers?.['Authorization']).toBe(
      `Basic ${Buffer.from(':temporary').toString('base64')}`,
    );
  });

  it('tracks status transitions and clears secrets on expiry', () => {
    const { manager } = createManager();

    manager.setValidating();
    expect(manager.view().status).toBe('validating');

    manager.activate(SCOPE, 'pat');
    manager.setRefreshTimes('2026-11-20T12:00:00.000Z', '2026-11-20T12:01:00.000Z');
    expect(manager.view()).toMatchObject({
      status: 'connected',
      lastRefreshAtUtc: '2026-11-20T12:00:00.000Z',
      nextRefreshAllowedAtUtc: '2026-11-20T12:01:00.000Z',
    });

    manager.mark('offline', 'ADO_SERVER');
    expect(manager.hasPat()).toBe(true);
    expect(manager.lastError()).toBe('ADO_SERVER');

    manager.mark('expired', 'ADO_UNAUTHORIZED');
    expect(manager.hasPat()).toBe(false);
    expect(manager.currentScope()).toMatchObject({ scopeKey: 'contoso' });
    expect(() => manager.requireUrls()).toThrow();

    manager.activate(SCOPE, 'pat-2');
    manager.mark('forbidden', 'ADO_FORBIDDEN');
    expect(manager.hasPat()).toBe(true);

    manager.mark('missing-secret', 'ADO_MISSING_SECRET');
    expect(manager.hasPat()).toBe(false);

    manager.activate(SCOPE, 'pat-3');
    manager.deactivate();
    expect(manager.view()).toMatchObject({
      status: 'disconnected',
      lastRefreshAtUtc: null,
      nextRefreshAllowedAtUtc: null,
    });
    expect(manager.currentScope()).toBeNull();
    expect(manager.hasPat()).toBe(false);
  });

  it('checks 2xx responses through ensureOk', () => {
    const { manager } = createManager();
    const base = { headers: {}, body: null, bytes: 0, requestId: 'id' };

    expect(() => manager.ensureOk({ ...base, status: 200 })).not.toThrow();
    expect(() => manager.ensureOk({ ...base, status: 429 })).toThrow(
      expect.objectContaining({ code: 'ADO_RATE_LIMITED' }),
    );
  });
});
