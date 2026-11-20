import { describe, expect, it } from 'vitest';
import type { ConnectInput } from '@shared/domain/ado';
import { createHarness, type GatewayHarness } from './helpers/harness';
import { installHealthyHandlers } from './helpers/healthy';

const CONNECT: ConnectInput = {
  organization: 'Contoso',
  project: 'Portal',
  pat: 'awa-test-pat-details',
  commandId: 'cmd-details',
};

async function connected(harness: GatewayHarness): Promise<void> {
  installHealthyHandlers(harness.client);
  await harness.gateway.connect(CONNECT);
}

describe('AzureDevOpsGateway details', () => {
  it('fetches details, converts HTML to text and caches them', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.on('/wit/workitems/:id', (request) => {
      if (request.method === 'PATCH') {
        return { body: {} };
      }
      return {
        body: {
          id: 1,
          fields: {
            'System.Description':
              '<div>Description<script>alert(1)</script><img src=x onerror=alert(2)></div>',
            'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Done</li></ul>',
          },
        },
      };
    });

    const first = await harness.gateway.getDetails(1);

    expect(first.source).toBe('network');
    expect(first.details).toMatchObject({
      workItemId: 1,
      descriptionText: 'Description',
    });
    expect(first.details?.acceptanceCriteriaText).toContain('Done');
    expect(first.details?.descriptionText).not.toContain('alert');
    expect(first.details?.descriptionText).not.toContain('<');

    const detailsRequests = harness.client.requestsFor('/wit/workitems/:id');
    expect(detailsRequests).toHaveLength(1);

    const second = await harness.gateway.getDetails(1);
    expect(second.source).toBe('cache');
    expect(harness.client.requestsFor('/wit/workitems/:id')).toHaveLength(1);
    expect(JSON.stringify(harness.logger.records)).not.toContain('Description');
  });

  it('returns cached details as stale when the network fails after the TTL', async () => {
    const harness = createHarness();
    await connected(harness);
    await harness.gateway.getDetails(1);

    harness.clock.advance(6 * 60 * 1000);
    harness.client.once('/wit/workitems/:id', { status: 500 });

    const result = await harness.gateway.getDetails(1);

    expect(result.source).toBe('cache');
    expect(result.stale).toBe(true);
    expect(result.warning?.code).toBe('ADO_SERVER');
    expect(result.details?.descriptionText).toBe('Description');
    expect(harness.logger.records.some((entry) => entry.event === 'ado.details.stale')).toBe(true);
  });

  it('returns null and a warning when there is no cache', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 404 });

    const result = await harness.gateway.getDetails(2);

    expect(result.details).toBeNull();
    expect(result.warning?.code).toBe('ADO_NOT_FOUND');
  });

  it('expires the connection on a 401 while fetching details', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 401 });

    const result = await harness.gateway.getDetails(1);

    expect(result.details).toBeNull();
    expect(result.warning).toMatchObject({
      code: 'ADO_UNAUTHORIZED',
      action: 'renew-pat',
    });
    expect(harness.gateway.getConnection().status).toBe('expired');
    expect(harness.gateway.hasPat()).toBe(false);
  });

  it('rejects an invalid work item id without a request', async () => {
    const harness = createHarness();
    await connected(harness);
    const before = harness.client.requests.filter(
      (request) => request.route === '/wit/workitems/:id',
    ).length;

    const result = await harness.gateway.getDetails(0);

    expect(result.details).toBeNull();
    expect(result.warning?.code).toBe('ADO_INVALID_INPUT');
    expect(
      harness.client.requests.filter((request) => request.route === '/wit/workitems/:id'),
    ).toHaveLength(before);
  });
});
