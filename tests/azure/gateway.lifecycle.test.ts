import { describe, expect, it } from 'vitest';
import type { ConnectInput } from '@shared/domain/ado';
import type { PersistedCacheData, PersistedScope } from '@shared/domain/store';
import { createHarness, waitFor, type GatewayHarness } from './helpers/harness';
import { installHealthyHandlers } from './helpers/healthy';

const CONNECT: ConnectInput = {
  organization: 'Contoso',
  project: 'Portal',
  pat: 'awa-test-pat-lifecycle',
  commandId: 'cmd-lifecycle',
};

const SCOPE: PersistedScope = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};

async function connected(harness: GatewayHarness): Promise<void> {
  installHealthyHandlers(harness.client);
  await harness.gateway.connect(CONNECT);
}

function seedCache(harness: GatewayHarness): PersistedCacheData {
  const data: PersistedCacheData = {
    fetchedAtUtc: '2026-11-20T12:00:00.000Z',
    items: [
      {
        workItemId: 9,
        title: 'Cached task',
        state: 'New',
        category: 'Proposed',
        workItemType: 'Task',
        url: 'https://dev.azure.com/Contoso/Portal/_workitems/edit/9',
        changedAtUtc: null,
      },
    ],
  };
  harness.cache.data = data;
  return data;
}

describe('AzureDevOpsGateway lifecycle', () => {
  it('renews the PAT in the same scope, clears the pending and refreshes', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.pending.pending = {
      workItemId: 3,
      fromState: 'New',
      toState: 'Active',
      lastErrorCode: 'ADO_SERVER',
      attempts: 1,
      createdAtUtc: '2026-11-20T12:00:00.000Z',
      updatedAtUtc: '2026-11-20T12:00:00.000Z',
    };

    const result = await harness.gateway.renewPat({
      ...CONNECT,
      pat: 'awa-test-pat-renewed',
    });

    expect(result.connected).toBe(true);
    expect(harness.secret.pats.get('contoso')).toBe('awa-test-pat-renewed');
    expect(harness.scopeStore.calls).toBe(1);
    expect(harness.pending.pending).toBeNull();
    expect(harness.gateway.getConnection().status).toBe('connected');
  });

  it('rejects renewing a different organization', async () => {
    const harness = createHarness();
    await connected(harness);

    await expect(
      harness.gateway.renewPat({ ...CONNECT, organization: 'Other' }),
    ).rejects.toMatchObject({ code: 'ADO_INVALID_INPUT' });
    expect(harness.secret.pats.get('contoso')).toBe(CONNECT.pat);
  });

  it('renews through connect when there is no current connection', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client);

    const result = await harness.gateway.renewPat(CONNECT);

    expect(result.connected).toBe(true);
    expect(harness.secret.pats.get('contoso')).toBe(CONNECT.pat);
  });

  it('renews a different project as a scope change', async () => {
    const harness = createHarness();
    await connected(harness);

    const result = await harness.gateway.renewPat({
      ...CONNECT,
      project: 'Other',
    });

    expect(result.connected).toBe(true);
    expect(harness.scopeStore.scope?.project).toBe('Other');
    expect(harness.scopeStore.calls).toBe(2);
  });

  it('reuses the same scope without initializing the store again', async () => {
    const harness = createHarness();
    await connected(harness);

    await harness.gateway.connect({ ...CONNECT, pat: 'awa-test-pat-again' });

    expect(harness.scopeStore.calls).toBe(1);
    expect(harness.secret.pats.get('contoso')).toBe('awa-test-pat-again');
  });

  it('activates with a saved PAT and loads the persisted cache', async () => {
    const harness = createHarness();
    const data = seedCache(harness);
    harness.secret.pats.set('contoso', 'awa-test-pat-activate');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    harness.client.on('/wit/wiql', async () => {
      await gate;
      return { body: { workItems: [] } };
    });

    await harness.gateway.activate(SCOPE);

    expect(harness.gateway.getConnection().status).toBe('connected');
    expect(harness.gateway.hasPat()).toBe(true);
    expect(harness.gateway.getCache().items).toEqual(data.items);
    release();
  });

  it('activates as missing-secret when the vault has no PAT', async () => {
    const harness = createHarness();
    seedCache(harness);

    await harness.gateway.activate(SCOPE);

    expect(harness.gateway.getConnection().status).toBe('missing-secret');
    expect(harness.gateway.hasPat()).toBe(false);
    expect(harness.gateway.getCache().items).toHaveLength(1);
    expect(harness.logger.records.some((entry) => entry.event === 'ado.auth.missing_secret')).toBe(
      true,
    );
  });

  it('activates as missing-secret when reading the vault fails', async () => {
    const harness = createHarness();
    harness.secret.failRead = new Error('vault failure');

    await harness.gateway.activate(SCOPE);

    expect(harness.gateway.getConnection().status).toBe('missing-secret');
  });

  it('deactivates, clears the cache and the pending transition', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.pending.pending = {
      workItemId: 3,
      fromState: 'New',
      toState: 'Active',
      lastErrorCode: 'ADO_SERVER',
      attempts: 1,
      createdAtUtc: '2026-11-20T12:00:00.000Z',
      updatedAtUtc: '2026-11-20T12:00:00.000Z',
    };

    await harness.gateway.deactivate();

    expect(harness.gateway.getConnection().status).toBe('disconnected');
    expect(harness.gateway.hasPat()).toBe(false);
    expect(harness.gateway.getCache().items).toEqual([]);
    expect(harness.pending.pending).toBeNull();
  });

  it('enqueues a transition on explicit interaction without a pending', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.focus.workItemId = 3;

    await harness.gateway.onUserInteraction('select');
    await waitFor(
      () =>
        harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.state === 'Active',
    );

    expect(harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.category).toBe(
      'InProgress',
    );
  });

  it('shuts down the transition and refresh coordinators', async () => {
    const harness = createHarness();
    await connected(harness);

    await expect(harness.gateway.shutdown()).resolves.toBeUndefined();
    expect(harness.gateway.getConnection().status).toBe('disconnected');
  });
});
