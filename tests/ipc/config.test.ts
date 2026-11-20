import { describe, expect, it } from 'vitest';
import { resolveIpcConfig } from '@main/ipc/config';

describe('resolveIpcConfig', () => {
  it('uses the documented defaults', () => {
    expect(resolveIpcConfig({}, null)).toEqual({
      readPerSec: 20,
      readBurst: 40,
      mutatingPerSec: 5,
      mutatingBurst: 10,
      maxPayloadBytes: 65_536,
      stateDebounceMs: 50,
      maxWarnings: 10,
      maxTotalsIds: 1000,
      maxCommandIdChars: 64,
      devRendererOrigin: null,
      externalAllowedHost: 'dev.azure.com',
      busyRetryMs: 1000,
    });
  });

  it('derives the dev origin and accepts overrides', () => {
    const config = resolveIpcConfig(
      {
        AWA_RENDERER_ORIGIN: 'http://localhost:6000',
        AWA_IPC_RATE_READ_PER_SEC: '30',
        AWA_IPC_RATE_READ_BURST: '50',
        AWA_IPC_RATE_MUTATING_PER_SEC: '7',
        AWA_IPC_RATE_MUTATING_BURST: '12',
        AWA_IPC_MAX_PAYLOAD_BYTES: '2048',
        AWA_IPC_STATE_DEBOUNCE_MS: '0',
        AWA_IPC_MAX_WARNINGS: '4',
        AWA_IPC_MAX_TOTALS_IDS: '50',
        AWA_IPC_MAX_COMMAND_ID_CHARS: '12',
        AWA_EXTERNAL_ALLOWED_HOST: 'contoso.visualstudio.com',
        AWA_IPC_BUSY_RETRY_MS: '250',
      },
      'http://localhost:5173',
    );

    expect(config).toMatchObject({
      readPerSec: 30,
      readBurst: 50,
      mutatingPerSec: 7,
      mutatingBurst: 12,
      maxPayloadBytes: 2048,
      stateDebounceMs: 0,
      maxWarnings: 4,
      maxTotalsIds: 50,
      maxCommandIdChars: 12,
      devRendererOrigin: 'http://localhost:6000',
      externalAllowedHost: 'contoso.visualstudio.com',
      busyRetryMs: 250,
    });
  });

  it('ignores the dev origin outside development', () => {
    const config = resolveIpcConfig({ AWA_RENDERER_ORIGIN: 'http://localhost:6000' }, null);
    expect(config.devRendererOrigin).toBeNull();
  });

  it('falls back on invalid values', () => {
    const config = resolveIpcConfig(
      {
        AWA_IPC_RATE_READ_PER_SEC: '0',
        AWA_IPC_MAX_PAYLOAD_BYTES: 'abc',
        AWA_IPC_MAX_WARNINGS: '0',
        AWA_IPC_MAX_TOTALS_IDS: '-1',
        AWA_IPC_MAX_COMMAND_ID_CHARS: 'x',
        AWA_IPC_BUSY_RETRY_MS: '1',
        AWA_EXTERNAL_ALLOWED_HOST: 'https://evil.example',
      },
      'http://localhost:5173',
    );

    expect(config).toMatchObject({
      readPerSec: 20,
      maxPayloadBytes: 65_536,
      maxWarnings: 10,
      maxTotalsIds: 1000,
      maxCommandIdChars: 64,
      busyRetryMs: 1000,
      externalAllowedHost: 'dev.azure.com',
    });
  });
});
