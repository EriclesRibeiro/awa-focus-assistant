import { DEFAULT_EXTERNAL_HOST } from './external-links';

export interface IpcConfig {
  readPerSec: number;
  readBurst: number;
  mutatingPerSec: number;
  mutatingBurst: number;
  maxPayloadBytes: number;
  stateDebounceMs: number;
  maxWarnings: number;
  maxTotalsIds: number;
  maxCommandIdChars: number;
  devRendererOrigin: string | null;
  externalAllowedHost: string;
  busyRetryMs: number;
}

export function resolveIpcConfig(env: NodeJS.ProcessEnv, devRendererUrl: string | null): IpcConfig {
  const configuredOrigin = env['AWA_RENDERER_ORIGIN']?.trim();
  const devRendererOrigin = devRendererUrl ? configuredOrigin || devRendererUrl : null;
  const configuredHost =
    env['AWA_EXTERNAL_ALLOWED_HOST']?.trim().toLowerCase() || DEFAULT_EXTERNAL_HOST;

  return {
    readPerSec: readInt(env, 'AWA_IPC_RATE_READ_PER_SEC', 20, 1),
    readBurst: readInt(env, 'AWA_IPC_RATE_READ_BURST', 40, 1),
    mutatingPerSec: readInt(env, 'AWA_IPC_RATE_MUTATING_PER_SEC', 5, 1),
    mutatingBurst: readInt(env, 'AWA_IPC_RATE_MUTATING_BURST', 10, 1),
    maxPayloadBytes: readInt(env, 'AWA_IPC_MAX_PAYLOAD_BYTES', 65_536, 1024),
    stateDebounceMs: readInt(env, 'AWA_IPC_STATE_DEBOUNCE_MS', 50, 0),
    maxWarnings: readInt(env, 'AWA_IPC_MAX_WARNINGS', 10, 1),
    maxTotalsIds: readInt(env, 'AWA_IPC_MAX_TOTALS_IDS', 1000, 1),
    maxCommandIdChars: readInt(env, 'AWA_IPC_MAX_COMMAND_ID_CHARS', 64, 1),
    devRendererOrigin,
    externalAllowedHost: /^[a-z0-9.-]+$/.test(configuredHost)
      ? configuredHost
      : DEFAULT_EXTERNAL_HOST,
    busyRetryMs: readInt(env, 'AWA_IPC_BUSY_RETRY_MS', 1000, 100),
  };
}

function readInt(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number): number {
  const raw = env[key]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= min ? parsed : fallback;
}
