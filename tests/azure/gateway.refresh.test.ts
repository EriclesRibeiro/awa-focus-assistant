import { describe, expect, it } from 'vitest';
import type { ConnectInput } from '@shared/domain/ado';
import { createHarness, type GatewayHarness } from './helpers/harness';
import { installHealthyHandlers } from './helpers/healthy';

const CONNECT: ConnectInput = {
  organization: 'Contoso',
  project: 'Portal',
  pat: 'awa-test-pat-refresh',
  commandId: 'cmd-refresh',
};

async function connected(harness: GatewayHarness): Promise<void> {
  installHealthyHandlers(harness.client);
  await harness.gateway.connect(CONNECT);
}

describe('AzureDevOpsGateway refresh', () => {
  it('serves the cache within the 30 second window and refreshes after it', async () => {
    const harness = createHarness();
    await connected(harness);
    const before = harness.client.requestsFor('/wit/wiql').length;

    const fresh = await harness.gateway.refreshCache('expand');
    expect(fresh.source).toBe('cache');
    expect(harness.client.requestsFor('/wit/wiql')).toHaveLength(before);

    harness.clock.advance(31_000);
    const network = await harness.gateway.refreshCache('expand');
    expect(network.source).toBe('network');
    expect(harness.client.requestsFor('/wit/wiql')).toHaveLength(before + 1);
  });

  it('coalesces concurrent refreshes into one call', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.clock.advance(31_000);
    const before = harness.client.requestsFor('/wit/wiql').length;

    const results = await Promise.all(
      Array.from({ length: 10 }, () => harness.gateway.refreshCache('manual')),
    );

    expect(results.every((result) => result.source === 'network')).toBe(true);
    expect(harness.client.requestsFor('/wit/wiql')).toHaveLength(before + 1);
  });

  it('respects Retry-After from a 429 and keeps the previous cache', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client);
    harness.client.once('/wit/wiql', { body: { workItems: [] } });
    harness.client.once('/wit/wiql', {
      status: 429,
      headers: { 'retry-after': '120' },
    });

    const result = await harness.gateway.connect(CONNECT);

    expect(result.connected).toBe(true);
    expect(result.refresh.source).toBe('cache');
    expect(result.refresh.warnings[0]?.code).toBe('ADO_RATE_LIMITED');
    expect(harness.gateway.getConnection().status).toBe('offline');
    expect(harness.gateway.getConnection().nextRefreshAllowedAtUtc).not.toBeNull();

    const before = harness.client.requestsFor('/wit/wiql').length;
    const limited = await harness.gateway.refreshCache('manual');
    expect(limited.source).toBe('cache');
    expect(limited.warnings[0]?.code).toBe('ADO_RATE_LIMITED');
    expect(harness.client.requestsFor('/wit/wiql')).toHaveLength(before);

    harness.clock.advance(121_000);
    const recovered = await harness.gateway.refreshCache('manual');
    expect(recovered.source).toBe('network');
    expect(recovered.items.map((item) => item.workItemId)).toEqual([1, 3, 5]);
    expect(harness.gateway.getConnection().status).toBe('connected');
  });

  it('keeps the cache and goes offline on 5xx or network failure', async () => {
    const server = createHarness();
    await connected(server);
    server.client.once('/wit/wiql', { status: 500 });
    const serverResult = await server.gateway.refreshCache('manual');

    expect(serverResult.source).toBe('cache');
    expect(serverResult.warnings[0]?.code).toBe('ADO_SERVER');
    expect(server.gateway.getConnection().status).toBe('offline');
    expect(server.gateway.getCache().items).toHaveLength(3);

    const network = createHarness();
    await connected(network);
    network.client.once('/wit/wiql', () => {
      throw new TypeError('fetch failed');
    });
    const networkResult = await network.gateway.refreshCache('manual');

    expect(networkResult.source).toBe('cache');
    expect(networkResult.warnings[0]?.code).toBe('ADO_NETWORK');
    expect(network.gateway.getConnection().status).toBe('offline');
  });

  it('expires the connection on 401 and keeps the cache', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/wiql', { status: 401 });

    const result = await harness.gateway.refreshCache('manual');

    expect(result.source).toBe('cache');
    expect(result.warnings[0]?.code).toBe('ADO_UNAUTHORIZED');
    expect(harness.gateway.getConnection().status).toBe('expired');
    expect(harness.gateway.hasPat()).toBe(false);
    expect(harness.gateway.getCache().items).toHaveLength(3);
    expect(harness.logger.records.some((entry) => entry.event === 'ado.auth.expired')).toBe(true);

    const before = harness.client.requestsFor('/wit/wiql').length;
    const again = await harness.gateway.refreshCache('manual');
    expect(again.warnings[0]?.code).toBe('ADO_UNAUTHORIZED');
    expect(harness.client.requestsFor('/wit/wiql')).toHaveLength(before);
  });

  it('keeps unknown category items with an info warning', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client, {
      items: [{ id: 6, title: 'Custom', state: 'Custom', type: 'Task' }],
    });

    const result = await harness.gateway.connect(CONNECT);

    expect(result.refresh.items).toHaveLength(1);
    expect(result.refresh.items[0]).toMatchObject({
      workItemId: 6,
      category: 'Unknown',
    });
    expect(result.refresh.warnings.map((warning) => warning.code)).toContain('ADO_UNKNOWN_STATE');
  });

  it('returns a warning without a network call when disconnected', async () => {
    const harness = createHarness();

    const result = await harness.gateway.refreshCache('manual');

    expect(result.source).toBe('cache');
    expect(result.warnings[0]?.code).toBe('ADO_NOT_CONNECTED');
    expect(harness.client.requests).toHaveLength(0);
  });

  it('keeps the in-memory list and warns when the cache save fails', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.cache.failSave = true;

    const result = await harness.gateway.refreshCache('manual');

    expect(result.source).toBe('network');
    expect(result.items).toHaveLength(3);
    expect(result.warnings.map((warning) => warning.code)).toContain('ADO_CACHE_SAVE_FAILED');
    expect(harness.gateway.getCache().items).toHaveLength(3);
  });

  it('keeps the previous cache when every batch item is invalid', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.on('/wit/workitems', () => ({
      body: { value: [{ id: 1, fields: {} }] },
    }));

    const result = await harness.gateway.refreshCache('manual');

    expect(result.source).toBe('cache');
    expect(result.warnings[0]?.code).toBe('ADO_INVALID_RESPONSE');
    expect(result.items).toHaveLength(3);
  });

  it('truncates the list to maxItems and emits ADO_ITEM_LIMIT', async () => {
    const harness = createHarness({ maxItems: 2 });
    installHealthyHandlers(harness.client);

    const result = await harness.gateway.connect(CONNECT);

    expect(result.refresh.items).toHaveLength(1);
    expect(result.refresh.warnings.map((warning) => warning.code)).toContain('ADO_ITEM_LIMIT');
    expect(harness.logger.records.some((entry) => entry.event === 'ado.item.limit')).toBe(true);
  });
});
