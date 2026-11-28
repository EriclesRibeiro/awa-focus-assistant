import { describe, expect, it, vi } from 'vitest';
import { CHANNEL_NAMES, createChannelDefinitions, type ChannelDeps } from '@main/ipc/channels';
import { RecordingLogger } from '../focus/helpers/recording-logger';

function createDeps(): ChannelDeps {
  return {
    focus: {
      select: vi.fn(),
      totalsFor: vi.fn(() => []),
      snapshot: vi.fn(() => ({
        revision: 1,
        focus: null,
        updatedAtUtc: '2026-11-20T12:00:00.000Z',
      })),
      clearForScopeChange: vi.fn(),
    },
    gateway: {
      connect: vi.fn(),
      renewPat: vi.fn(),
      deactivate: vi.fn(),
      activate: vi.fn(),
      refreshCache: vi.fn(),
      getDetails: vi.fn(),
      getCache: vi.fn(() => ({
        fetchedAtUtc: null,
        stale: false,
        items: [],
      })),
      getConnection: vi.fn(() => ({
        status: 'disconnected' as const,
        lastRefreshAtUtc: null,
        nextRefreshAllowedAtUtc: null,
      })),
      hasPat: vi.fn(() => false),
      onUserInteraction: vi.fn(),
    },
    store: {
      getScope: vi.fn(() => null),
      getConfig: vi.fn(() => ({
        automationEnabled: true,
        globalShortcut: null,
        barAnchor: 'top' as const,
      })),
      getPendingTransition: vi.fn(() => null),
      status: vi.fn(() => ({
        mode: 'read-write' as const,
        schemaVersion: 1,
        lastErrorCode: null,
        retryAtUtc: null,
      })),
      saveConfig: vi.fn(),
      changeProject: vi.fn(),
    },
    secret: { deletePat: vi.fn() },
    composer: {
      barBootstrap: vi.fn(),
      composeSettings: vi.fn(),
    },
    warnings: { push: vi.fn() },
    openSettings: vi.fn(),
    openExternal: vi.fn(),
    getVersion: vi.fn(() => '0.1.0'),
    getPlatform: vi.fn(() => 'win32'),
    onMode: vi.fn(),
    onSetPaused: vi.fn().mockResolvedValue(undefined),
    onAnchorChange: vi.fn(),
    onShortcutChange: vi.fn().mockResolvedValue(undefined),
    logger: new RecordingLogger(),
  };
}

const CONFIG = {
  maxTotalsIds: 1000,
  maxCommandIdChars: 64,
  externalAllowedHost: 'dev.azure.com',
};

describe('IPC channel contract', () => {
  it('defines every channel with roles, schema and handler', () => {
    const definitions = createChannelDefinitions(createDeps(), CONFIG);

    expect(definitions.map((definition) => definition.name).sort()).toEqual(
      [...CHANNEL_NAMES].sort(),
    );

    for (const definition of definitions) {
      expect(definition.roles.length).toBeGreaterThan(0);
      expect(definition.schema).toBeDefined();
      expect(definition.handler).toBeTypeOf('function');
      expect(['read', 'mutating']).toContain(definition.rateClass);
    }
  });

  it('keeps the role matrix separated', () => {
    const definitions = createChannelDefinitions(createDeps(), CONFIG);
    const byName = new Map(definitions.map((definition) => [definition.name, definition]));

    expect(byName.get('bar:getState')?.roles).toEqual(['bar']);
    expect(byName.get('focus:select')?.roles).toEqual(['bar']);
    expect(byName.get('settings:getState')?.roles).toEqual(['settings']);
    expect(byName.get('settings:connect')?.roles).toEqual(['settings']);
    expect(byName.get('app:getInfo')?.roles).toEqual(['bar', 'settings']);
  });

  it('uses strict schemas that reject unknown fields', () => {
    const definitions = createChannelDefinitions(createDeps(), CONFIG);
    const byName = new Map(definitions.map((definition) => [definition.name, definition]));

    const select = byName.get('focus:select');
    expect(select?.schema.safeParse({ workItemId: 1, commandId: 'cmd-1' }).success).toBe(true);
    expect(
      select?.schema.safeParse({
        workItemId: 1,
        commandId: 'cmd-1',
        extra: true,
      }).success,
    ).toBe(false);

    expect(byName.get('bar:getState')?.schema.safeParse({}).success).toBe(true);
    expect(byName.get('bar:getState')?.schema.safeParse({ extra: true }).success).toBe(false);
  });
});
