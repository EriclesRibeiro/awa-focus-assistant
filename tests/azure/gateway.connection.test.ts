import { describe, expect, it } from 'vitest';
import { StoreError } from '@main/persistence/errors';
import { SecretError } from '@main/secrets/secret-errors';
import { createHarness } from './helpers/harness';
import { installHealthyHandlers } from './helpers/healthy';

const CONNECT = {
  organization: 'Contoso',
  project: 'Portal',
  pat: 'awa-test-pat-connection',
  commandId: 'cmd-connect',
};

describe('AzureDevOpsGateway connect', () => {
  it('validates, saves the secret, initializes the scope and loads the cache', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client);

    const result = await harness.gateway.connect(CONNECT);

    expect(result.connected).toBe(true);
    expect(harness.secret.pats.get('contoso')).toBe(CONNECT.pat);
    expect(harness.scopeStore.scope).toMatchObject({
      organization: 'Contoso',
      project: 'Portal',
      scopeKey: 'contoso',
      projectKey: 'portal',
    });
    expect(harness.gateway.getConnection().status).toBe('connected');

    const cache = harness.gateway.getCache();
    expect(cache.items.map((item) => item.workItemId)).toEqual([1, 3, 5]);
    expect(cache.items.find((item) => item.workItemId === 1)?.category).toBe('InProgress');
    expect(cache.items.find((item) => item.workItemId === 3)?.category).toBe('Proposed');
    expect(cache.items.find((item) => item.workItemId === 5)?.category).toBe('Proposed');
    expect(harness.cache.data.fetchedAtUtc).not.toBeNull();

    const validation = harness.client.requestsFor('/wit/wiql')[0];
    expect(validation?.headers?.['Authorization']).toBeDefined();
    expect(validation?.url).not.toContain(CONNECT.pat);
    const authorization = validation?.headers?.['Authorization'] ?? '';
    expect(Buffer.from(authorization.slice('Basic '.length), 'base64').toString('utf8')).toBe(
      `:${CONNECT.pat}`,
    );

    expect(harness.logger.records.some((entry) => entry.event === 'ado.connect.succeeded')).toBe(
      true,
    );
    expect(JSON.stringify(harness.logger.records)).not.toContain(CONNECT.pat);
    expect(JSON.stringify(harness.logger.records)).not.toContain('Task 1');
    expect(JSON.stringify(harness.logger.records)).not.toContain('Description');
  });

  it('does not save anything when validation returns 401', async () => {
    const harness = createHarness();
    harness.client.on('/wit/wiql', { status: 401 });

    await expect(harness.gateway.connect(CONNECT)).rejects.toMatchObject({
      code: 'ADO_UNAUTHORIZED',
    });

    expect(harness.secret.pats.size).toBe(0);
    expect(harness.scopeStore.scope).toBeNull();
    expect(harness.gateway.getConnection().status).toBe('disconnected');
    expect(harness.logger.records.some((entry) => entry.event === 'ado.connect.failed')).toBe(true);
  });

  it('does not save anything for 403 or 404', async () => {
    const forbidden = createHarness();
    forbidden.client.on('/wit/wiql', { status: 403 });
    await expect(forbidden.gateway.connect(CONNECT)).rejects.toMatchObject({
      code: 'ADO_FORBIDDEN',
    });
    expect(forbidden.secret.pats.size).toBe(0);

    const missing = createHarness();
    missing.client.on('/wit/wiql', { status: 404 });
    await expect(missing.gateway.connect(CONNECT)).rejects.toMatchObject({
      code: 'ADO_NOT_FOUND',
    });
    expect(missing.secret.pats.size).toBe(0);
  });

  it('does not initialize the store when saving the secret fails', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client);
    harness.secret.failSave = new SecretError('SECRET_WRITE_FAILED', 'Falha.');

    await expect(harness.gateway.connect(CONNECT)).rejects.toMatchObject({
      code: 'SECRET_WRITE_FAILED',
    });

    expect(harness.scopeStore.scope).toBeNull();
    expect(harness.gateway.getConnection().status).toBe('disconnected');
  });

  it('compensates the secret when initializing the store fails', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client);
    harness.scopeStore.fail = new StoreError('STORE_WRITE_FAILED', 'Falha.');

    await expect(harness.gateway.connect(CONNECT)).rejects.toMatchObject({
      code: 'STORE_WRITE_FAILED',
    });

    expect(harness.secret.pats.size).toBe(0);
    expect(harness.secret.deleted.map((scope) => scope.scopeKey)).toEqual(['contoso']);
    expect(harness.gateway.getConnection().status).toBe('disconnected');
  });

  it('rejects invalid input before making a network call', async () => {
    const harness = createHarness();

    await expect(
      harness.gateway.connect({ ...CONNECT, organization: 'con/toso' }),
    ).rejects.toMatchObject({ code: 'ADO_INVALID_INPUT' });
    await expect(harness.gateway.connect({ ...CONNECT, project: 'por/tal' })).rejects.toMatchObject(
      { code: 'ADO_INVALID_INPUT' },
    );
    await expect(harness.gateway.connect({ ...CONNECT, pat: '   ' })).rejects.toMatchObject({
      code: 'ADO_INVALID_INPUT',
    });

    expect(harness.client.requests).toHaveLength(0);
  });
});
