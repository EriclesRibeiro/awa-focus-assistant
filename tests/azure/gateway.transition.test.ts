import { describe, expect, it } from 'vitest';
import type { ConnectInput } from '@shared/domain/ado';
import { createHarness, waitFor, type GatewayHarness } from './helpers/harness';
import { installHealthyHandlers } from './helpers/healthy';

const CONNECT: ConnectInput = {
  organization: 'Contoso',
  project: 'Portal',
  pat: 'awa-test-pat-transition',
  commandId: 'cmd-transition',
};

const STARTED_AT = '2026-11-20T12:00:05.000Z';

async function connected(harness: GatewayHarness): Promise<void> {
  installHealthyHandlers(harness.client);
  await harness.gateway.connect(CONNECT);
}

function select(harness: GatewayHarness, workItemId: number): void {
  harness.focus.workItemId = workItemId;
  harness.focus.sessionId = `session-${workItemId}`;
  harness.gateway.onFocusStarted({
    sessionId: `session-${workItemId}`,
    workItemId,
    startedAtUtc: STARTED_AT,
    cause: 'select',
  });
}

function patchRequests(harness: GatewayHarness) {
  return harness.client.requests.filter((request) => request.method === 'PATCH');
}

function eventCount(harness: GatewayHarness, event: string): number {
  return harness.logger.records.filter((entry) => entry.event === event).length;
}

describe('AzureDevOpsGateway transition', () => {
  it('applies only System.State when the item is Proposed', async () => {
    const harness = createHarness();
    await connected(harness);

    select(harness, 3);
    await waitFor(
      () =>
        harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.state === 'Active',
    );

    const patches = patchRequests(harness);
    expect(patches).toHaveLength(1);
    expect(JSON.parse(patches[0]?.body ?? '[]')).toEqual([
      { op: 'replace', path: '/fields/System.State', value: 'Active' },
    ]);
    expect(harness.pending.pending).toBeNull();
    expect(harness.cache.data.items.find((item) => item.workItemId === 3)).toMatchObject({
      state: 'Active',
      category: 'InProgress',
    });
    expect(eventCount(harness, 'ado.transition.applied')).toBe(1);
  });

  it('skips an item already InProgress without a PATCH', async () => {
    const harness = createHarness();
    await connected(harness);

    select(harness, 1);
    await waitFor(() => eventCount(harness, 'ado.transition.skipped') > 0);

    expect(patchRequests(harness)).toHaveLength(0);
  });

  it('skips when automation is disabled', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.config.config.automationEnabled = false;

    select(harness, 3);
    await waitFor(() =>
      harness.logger.records.some(
        (entry) =>
          entry.event === 'ado.transition.skipped' && entry.fields['why'] === 'automation-off',
      ),
    );

    expect(patchRequests(harness)).toHaveLength(0);
    expect(harness.pending.pending).toBeNull();
  });

  it('fails without writing when the type has no InProgress state', async () => {
    const harness = createHarness();
    installHealthyHandlers(harness.client, {
      items: [{ id: 6, title: 'Epic', state: 'New', type: 'Epic' }],
      states: {
        Epic: [
          { name: 'New', category: 'Proposed' },
          { name: 'Done', category: 'Completed' },
        ],
      },
    });
    await harness.gateway.connect(CONNECT);

    select(harness, 6);
    await waitFor(() => eventCount(harness, 'ado.transition.failed') > 0);

    expect(patchRequests(harness)).toHaveLength(0);
    expect(harness.pending.pending).toBeNull();
    expect(
      harness.logger.records.find((entry) => entry.event === 'ado.transition.failed')?.fields[
        'code'
      ],
    ).toBe('ADO_NO_INPROGRESS_STATE');
  });

  it('does not persist permanent failures', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 404 });

    select(harness, 3);
    await waitFor(() => eventCount(harness, 'ado.transition.failed') > 0);

    expect(harness.pending.pending).toBeNull();
    expect(
      harness.logger.records.find((entry) => entry.event === 'ado.transition.failed')?.fields[
        'code'
      ],
    ).toBe('ADO_NOT_FOUND');
  });

  it('persists one pending transition on a transient failure', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 500 });

    select(harness, 3);
    await waitFor(() => harness.pending.pending !== null);

    expect(harness.pending.pending).toMatchObject({
      workItemId: 3,
      fromState: 'New',
      toState: 'Active',
      lastErrorCode: 'ADO_SERVER',
      attempts: 1,
    });
    expect(eventCount(harness, 'ado.transition.pending')).toBe(1);
  });

  it('retries the pending once on explicit interaction and clears it on success', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 500 });
    select(harness, 3);
    await waitFor(() => harness.pending.pending !== null);

    await harness.gateway.onUserInteraction('retry');
    await waitFor(
      () =>
        harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.state === 'Active',
    );

    expect(harness.pending.pending).toBeNull();
    expect(patchRequests(harness)).toHaveLength(2);
    expect(eventCount(harness, 'ado.transition.applied')).toBe(1);
  });

  it('discards the previous pending after one attempt on focus change', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 500 });
    select(harness, 3);
    await waitFor(() => harness.pending.pending !== null);

    harness.client.once('/wit/workitems/:id', { status: 500 });
    select(harness, 5);
    await waitFor(
      () =>
        eventCount(harness, 'ado.transition.discarded') > 0 &&
        harness.gateway.getCache().items.find((item) => item.workItemId === 5)?.state === 'Active',
    );

    expect(harness.pending.pending).toBeNull();
    expect(patchRequests(harness)).toHaveLength(3);
    expect(
      harness.logger.records.find((entry) => entry.event === 'ado.transition.discarded')?.fields[
        'workItemId'
      ],
    ).toBe(3);
  });

  it('does not write on restore', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.focus.workItemId = 3;

    harness.gateway.onFocusStarted({
      sessionId: 'session-restore',
      workItemId: 3,
      startedAtUtc: STARTED_AT,
      cause: 'restore',
    });
    await waitFor(() =>
      harness.logger.records.some(
        (entry) => entry.event === 'ado.transition.skipped' && entry.fields['why'] === 'restore',
      ),
    );

    expect(patchRequests(harness)).toHaveLength(0);
  });

  it('does not retry a pending on restore or without interaction', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.pending.pending = {
      workItemId: 3,
      fromState: 'New',
      toState: 'Active',
      lastErrorCode: 'ADO_SERVER',
      attempts: 1,
      createdAtUtc: STARTED_AT,
      updatedAtUtc: STARTED_AT,
    };
    harness.gateway.onFocusStarted({
      sessionId: 'session-restore',
      workItemId: 3,
      startedAtUtc: STARTED_AT,
      cause: 'restore',
    });

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(patchRequests(harness)).toHaveLength(0);
    expect(harness.pending.pending).not.toBeNull();
  });

  it('does not persist 409 conflicts', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 409 });

    select(harness, 3);
    await waitFor(() =>
      harness.logger.records.some((entry) => entry.event === 'ado.transition.failed'),
    );
    expect(harness.pending.pending).toBeNull();
  });

  it('fetches a stale summary by id before transitioning', async () => {
    const harness = createHarness();
    await connected(harness);
    const batchesBefore = harness.client.requestsFor('/wit/workitems').length;
    harness.clock.advance(31_000);

    select(harness, 3);
    await waitFor(
      () =>
        harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.state === 'Active',
    );

    expect(harness.client.requestsFor('/wit/workitems').length).toBeGreaterThan(batchesBefore);
  });

  it('fails when the item cannot be fetched', async () => {
    const harness = createHarness();
    await connected(harness);

    select(harness, 99);
    await waitFor(() => eventCount(harness, 'ado.transition.failed') > 0);

    expect(harness.pending.pending).toBeNull();
  });

  it('fails without a connection', async () => {
    const harness = createHarness();
    harness.focus.workItemId = 3;

    await harness.gateway.onUserInteraction('select');
    await waitFor(() => eventCount(harness, 'ado.transition.failed') > 0);

    expect(harness.pending.pending).toBeNull();
    expect(patchRequests(harness)).toHaveLength(0);
  });

  it('expires the connection on a 401 during the PATCH', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 401 });

    select(harness, 3);
    await waitFor(() => harness.logger.records.some((entry) => entry.event === 'ado.auth.expired'));

    expect(harness.gateway.getConnection().status).toBe('expired');
    expect(harness.gateway.hasPat()).toBe(false);
    expect(harness.pending.pending).toBeNull();
  });

  it('logs a pending save failure but keeps the in-memory attempt', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.pending.failSave = true;
    harness.client.once('/wit/workitems/:id', { status: 500 });

    select(harness, 3);
    await waitFor(() =>
      harness.logger.records.some((entry) => entry.event === 'ado.transition.pending_save_failed'),
    );

    expect(harness.pending.pending).toBeNull();
    expect(eventCount(harness, 'ado.transition.pending')).toBe(1);
  });

  it('logs a cache save failure after a successful PATCH', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.cache.failSave = true;

    select(harness, 3);
    await waitFor(
      () =>
        harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.state === 'Active',
    );

    expect(harness.logger.records.some((entry) => entry.event === 'ado.cache.save_failed')).toBe(
      true,
    );
  });

  it('clears the pending when automation is disabled on the next focus', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 500 });
    select(harness, 3);
    await waitFor(() => harness.pending.pending !== null);

    harness.config.config.automationEnabled = false;
    select(harness, 5);
    await waitFor(() => harness.pending.pending === null);

    expect(patchRequests(harness)).toHaveLength(1);
    expect(
      harness.logger.records.some(
        (entry) =>
          entry.event === 'ado.transition.skipped' && entry.fields['why'] === 'automation-off',
      ),
    ).toBe(true);
  });

  it('discards a pending that is no longer focused on interaction', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', { status: 500 });
    select(harness, 3);
    await waitFor(() => harness.pending.pending !== null);

    harness.focus.workItemId = 5;
    await harness.gateway.onUserInteraction('retry');
    await waitFor(() => harness.pending.pending === null);

    expect(eventCount(harness, 'ado.transition.discarded')).toBe(1);
    expect(patchRequests(harness)).toHaveLength(1);
  });

  it('respects the 429 window before retrying a pending', async () => {
    const harness = createHarness();
    await connected(harness);
    harness.client.once('/wit/workitems/:id', {
      status: 429,
      headers: { 'retry-after': '120' },
    });
    select(harness, 3);
    await waitFor(() => harness.pending.pending !== null);
    const patches = patchRequests(harness).length;

    await harness.gateway.onUserInteraction('retry');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(patchRequests(harness)).toHaveLength(patches);

    harness.clock.advance(121_000);
    await harness.gateway.onUserInteraction('retry');
    await waitFor(
      () =>
        harness.gateway.getCache().items.find((item) => item.workItemId === 3)?.state === 'Active',
    );
    expect(harness.pending.pending).toBeNull();
  });
});
