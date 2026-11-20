import { describe, expect, it } from 'vitest';
import { AdoError } from '@main/azure/errors';
import { DetailsService } from '@main/azure/details';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

function createService(
  options: {
    clock?: FakeClock;
    maxItems?: number;
    fetch?: (id: number) => Promise<{ descriptionHtml: string; acceptanceHtml: string }>;
  } = {},
): {
  service: DetailsService;
  clock: FakeClock;
  logger: RecordingLogger;
  calls: () => number;
} {
  const clock = options.clock ?? new FakeClock();
  const logger = new RecordingLogger();
  let calls = 0;
  const service = new DetailsService({
    fetch:
      options.fetch ??
      ((id) => {
        calls += 1;
        return Promise.resolve({
          descriptionHtml: `<p>Description ${id}</p>`,
          acceptanceHtml: '<p>Acceptance</p>',
        });
      }),
    logger,
    clock,
    ttlMs: 1000,
    maxItems: options.maxItems ?? 20,
    maxChars: 100,
    concurrency: 2,
  });
  return { service, clock, logger, calls: () => calls };
}

describe('DetailsService', () => {
  it('caches details, expires them after the TTL and evicts the LRU', async () => {
    const harness = createService({ maxItems: 2 });

    const first = await harness.service.get(1);
    expect(first.source).toBe('network');
    expect(first.details?.descriptionText).toBe('Description 1');
    expect(harness.calls()).toBe(1);

    const cached = await harness.service.get(1);
    expect(cached.source).toBe('cache');
    expect(harness.calls()).toBe(1);

    harness.clock.advance(1001);
    await harness.service.get(1);
    expect(harness.calls()).toBe(2);

    await harness.service.get(2);
    await harness.service.get(3);
    await harness.service.get(1);
    expect(harness.calls()).toBe(5);
  });

  it('shares a single in-flight fetch per item', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const harness = createService({
      fetch: async () => {
        calls += 1;
        await gate;
        return { descriptionHtml: '<p>D</p>', acceptanceHtml: '' };
      },
    });

    const first = harness.service.get(1);
    const second = harness.service.get(1);
    release();
    const [a, b] = await Promise.all([first, second]);

    expect(calls).toBe(1);
    expect(a.details).toEqual(b.details);
  });

  it('limits different items to two concurrent fetches', async () => {
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];
    const harness = createService({
      fetch: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise<void>((resolve) => {
          releases.push(resolve);
        });
        active -= 1;
        return { descriptionHtml: '<p>D</p>', acceptanceHtml: '' };
      },
    });

    const first = harness.service.get(1);
    const second = harness.service.get(2);
    const third = harness.service.get(3);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(maxActive).toBe(2);

    releases.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(maxActive).toBe(2);

    while (releases.length > 0) {
      releases.shift()?.();
    }
    await Promise.all([first, second, third]);
    expect(maxActive).toBe(2);
  });

  it('returns a stale cache on failure and null without a cache', async () => {
    let failure: AdoError | null = null;
    const harness = createService({
      fetch: (id) =>
        failure
          ? Promise.reject(failure)
          : Promise.resolve({
              descriptionHtml: `<p>Description ${id}</p>`,
              acceptanceHtml: '',
            }),
    });

    await harness.service.get(1);
    harness.clock.advance(1001);
    failure = new AdoError('ADO_SERVER', 'server', true);
    const stale = await harness.service.get(1);

    expect(stale).toMatchObject({ source: 'cache', stale: true });
    expect(stale.warning?.code).toBe('ADO_SERVER');
    expect(harness.logger.records.some((entry) => entry.event === 'ado.details.stale')).toBe(true);

    const missing = await harness.service.get(2);
    expect(missing.details).toBeNull();
    expect(missing.warning?.code).toBe('ADO_SERVER');
  });

  it('maps auth and connection failures to actionable warnings', async () => {
    const failure = new AdoError('ADO_UNAUTHORIZED', 'expired', false, 401);
    const harness = createService({
      fetch: () => Promise.reject(failure),
    });

    const unauthorized = await harness.service.get(1);
    expect(unauthorized.warning).toMatchObject({
      code: 'ADO_UNAUTHORIZED',
      action: 'renew-pat',
    });

    const forbidden = createService({
      fetch: () => Promise.reject(new AdoError('ADO_FORBIDDEN', 'forbidden', false)),
    });
    expect((await forbidden.service.get(1)).warning?.action).toBe('open-settings');

    const disconnected = createService({
      fetch: () => Promise.reject(new AdoError('ADO_NOT_CONNECTED', 'offline', false)),
    });
    expect((await disconnected.service.get(1)).warning?.action).toBe('reconnect');

    const network = createService({
      fetch: () => Promise.reject(new Error('boom')),
    });
    expect((await network.service.get(1)).warning?.code).toBe('ADO_NETWORK');
  });
});
