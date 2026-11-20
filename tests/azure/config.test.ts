import { describe, expect, it } from 'vitest';
import { DEFAULT_ADO_CONFIG, resolveAdoConfig } from '@main/azure/config';

describe('resolveAdoConfig', () => {
  it('uses defaults with the app version in the user agent', () => {
    const config = resolveAdoConfig({}, '2.0.0');

    expect(config).toMatchObject({
      apiVersion: '7.1',
      baseUrl: 'https://dev.azure.com',
      timeoutMs: 10_000,
      refreshMinIntervalMs: 30_000,
      batchSize: 200,
      maxItems: 5000,
      maxResponseBytes: 5 * 1024 * 1024,
      maxDetailsChars: 64_000,
      statesTtlMs: 86_400_000,
      detailsTtlMs: 300_000,
      detailsCacheItems: 20,
      retryAfterMaxMs: 3_600_000,
      transitionQueueMax: 10,
      userAgent: 'AWA/2.0.0',
    });
  });

  it('applies valid environment overrides', () => {
    const config = resolveAdoConfig(
      {
        AWA_ADO_API_VERSION: '7.2',
        AWA_ADO_BASE_URL: 'https://contoso.visualstudio.com',
        AWA_ADO_TIMEOUT_MS: '5000',
        AWA_ADO_REFRESH_MIN_INTERVAL_MS: '0',
        AWA_ADO_BATCH_SIZE: '100',
        AWA_ADO_MAX_ITEMS: '1000',
        AWA_ADO_MAX_RESPONSE_BYTES: '2048',
        AWA_ADO_MAX_DETAILS_CHARS: '2048',
        AWA_ADO_STATES_TTL_MS: '1000',
        AWA_ADO_DETAILS_TTL_MS: '2000',
        AWA_ADO_DETAILS_CACHE_ITEMS: '2',
        AWA_ADO_RETRY_AFTER_MAX_MS: '5000',
        AWA_ADO_TRANSITION_QUEUE_MAX: '3',
        AWA_ADO_USER_AGENT: 'AWA/test',
      },
      '1.0.0',
    );

    expect(config).toMatchObject({
      apiVersion: '7.2',
      baseUrl: 'https://contoso.visualstudio.com',
      timeoutMs: 5000,
      refreshMinIntervalMs: 0,
      batchSize: 100,
      maxItems: 1000,
      maxResponseBytes: 2048,
      maxDetailsChars: 2048,
      statesTtlMs: 1000,
      detailsTtlMs: 2000,
      detailsCacheItems: 2,
      retryAfterMaxMs: 5000,
      transitionQueueMax: 3,
      userAgent: 'AWA/test',
    });
  });

  it('falls back on invalid values', () => {
    const config = resolveAdoConfig(
      {
        AWA_ADO_TIMEOUT_MS: 'abc',
        AWA_ADO_BATCH_SIZE: '0',
        AWA_ADO_MAX_ITEMS: '-1',
        AWA_ADO_USER_AGENT: '   ',
        AWA_ADO_BASE_URL: '   ',
      },
      '1.0.0',
    );

    expect(config.timeoutMs).toBe(DEFAULT_ADO_CONFIG.timeoutMs);
    expect(config.batchSize).toBe(DEFAULT_ADO_CONFIG.batchSize);
    expect(config.maxItems).toBe(DEFAULT_ADO_CONFIG.maxItems);
    expect(config.userAgent).toBe('AWA/1.0.0');
    expect(config.baseUrl).toBe(DEFAULT_ADO_CONFIG.baseUrl);
  });
});
