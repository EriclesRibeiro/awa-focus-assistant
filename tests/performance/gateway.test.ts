import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { createHarness } from '../azure/helpers/harness';
import { installHealthyHandlers, type FixtureItem } from '../azure/helpers/healthy';

describe('AzureDevOpsGateway performance', () => {
  it('loads 500 items in 5 batches within 500 ms on the fake transport', async () => {
    const items: FixtureItem[] = Array.from({ length: 500 }, (_, index) => ({
      id: index + 1,
      title: `Task ${index + 1}`,
      state: 'New',
      type: 'Task',
    }));
    const harness = createHarness({ batchSize: 100, maxItems: 1000 });
    installHealthyHandlers(harness.client, { items });

    const startedAt = performance.now();
    const result = await harness.gateway.connect({
      organization: 'Contoso',
      project: 'Portal',
      pat: 'awa-test-pat-perf',
      commandId: 'cmd-perf',
    });
    const durationMs = performance.now() - startedAt;

    expect(result.refresh.items).toHaveLength(500);
    expect(harness.client.requestsFor('/wit/workitems')).toHaveLength(5);
    expect(durationMs).toBeLessThan(500);
  });
});
