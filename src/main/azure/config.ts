export interface AdoConfig {
  apiVersion: string;
  baseUrl: string;
  timeoutMs: number;
  refreshMinIntervalMs: number;
  batchSize: number;
  maxItems: number;
  maxResponseBytes: number;
  maxDetailsChars: number;
  statesTtlMs: number;
  detailsTtlMs: number;
  detailsCacheItems: number;
  retryAfterMaxMs: number;
  transitionQueueMax: number;
  userAgent: string;
}

export const DEFAULT_ADO_CONFIG: AdoConfig = {
  apiVersion: '7.1',
  baseUrl: 'https://dev.azure.com',
  timeoutMs: 10_000,
  refreshMinIntervalMs: 30_000,
  batchSize: 200,
  maxItems: 5000,
  maxResponseBytes: 5 * 1024 * 1024,
  maxDetailsChars: 64_000,
  statesTtlMs: 24 * 60 * 60 * 1000,
  detailsTtlMs: 5 * 60 * 1000,
  detailsCacheItems: 20,
  retryAfterMaxMs: 60 * 60 * 1000,
  transitionQueueMax: 10,
  userAgent: 'AWA/0.1.0',
};

export function resolveAdoConfig(env: NodeJS.ProcessEnv, appVersion: string): AdoConfig {
  return {
    apiVersion: readString(env, 'AWA_ADO_API_VERSION', DEFAULT_ADO_CONFIG.apiVersion),
    baseUrl: readString(env, 'AWA_ADO_BASE_URL', DEFAULT_ADO_CONFIG.baseUrl),
    timeoutMs: readInt(env, 'AWA_ADO_TIMEOUT_MS', DEFAULT_ADO_CONFIG.timeoutMs, 1000),
    refreshMinIntervalMs: readInt(
      env,
      'AWA_ADO_REFRESH_MIN_INTERVAL_MS',
      DEFAULT_ADO_CONFIG.refreshMinIntervalMs,
      0,
    ),
    batchSize: readInt(env, 'AWA_ADO_BATCH_SIZE', DEFAULT_ADO_CONFIG.batchSize, 1),
    maxItems: readInt(env, 'AWA_ADO_MAX_ITEMS', DEFAULT_ADO_CONFIG.maxItems, 1),
    maxResponseBytes: readInt(
      env,
      'AWA_ADO_MAX_RESPONSE_BYTES',
      DEFAULT_ADO_CONFIG.maxResponseBytes,
      1024,
    ),
    maxDetailsChars: readInt(
      env,
      'AWA_ADO_MAX_DETAILS_CHARS',
      DEFAULT_ADO_CONFIG.maxDetailsChars,
      1024,
    ),
    statesTtlMs: readInt(env, 'AWA_ADO_STATES_TTL_MS', DEFAULT_ADO_CONFIG.statesTtlMs, 1),
    detailsTtlMs: readInt(env, 'AWA_ADO_DETAILS_TTL_MS', DEFAULT_ADO_CONFIG.detailsTtlMs, 1),
    detailsCacheItems: readInt(
      env,
      'AWA_ADO_DETAILS_CACHE_ITEMS',
      DEFAULT_ADO_CONFIG.detailsCacheItems,
      1,
    ),
    retryAfterMaxMs: readInt(
      env,
      'AWA_ADO_RETRY_AFTER_MAX_MS',
      DEFAULT_ADO_CONFIG.retryAfterMaxMs,
      1000,
    ),
    transitionQueueMax: readInt(
      env,
      'AWA_ADO_TRANSITION_QUEUE_MAX',
      DEFAULT_ADO_CONFIG.transitionQueueMax,
      1,
    ),
    userAgent: readString(env, 'AWA_ADO_USER_AGENT', `AWA/${appVersion}`),
  };
}

function readString(env: NodeJS.ProcessEnv, key: string, fallback: string): string {
  const value = env[key]?.trim();
  return value ? value : fallback;
}

function readInt(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number): number {
  const raw = env[key]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= min ? parsed : fallback;
}
