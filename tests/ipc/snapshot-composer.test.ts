import { describe, expect, it } from 'vitest';
import type { AdoWarning, ConnectionView } from '@shared/domain/ado';
import type { PersistedConfig, PendingTransition, StoreStatus } from '@shared/domain/store';
import type { WarningView } from '@shared/contracts/bar';
import { SnapshotComposer } from '@main/ipc/snapshot-composer';
import { WarningCollector } from '@main/ipc/warnings';

const NOW = '2026-11-20T12:00:00.000Z';
const SCOPE = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};
const CONFIG: PersistedConfig = {
  automationEnabled: true,
  globalShortcut: null,
  barAnchor: 'top',
};
const CACHE = {
  fetchedAtUtc: NOW,
  stale: false,
  items: [
    {
      workItemId: 1,
      title: 'Task',
      state: 'Active',
      category: 'InProgress' as const,
      workItemType: 'Bug',
      url: 'https://dev.azure.com/Contoso/Portal/_workitems/edit/1',
      changedAtUtc: NOW,
    },
  ],
};
const CONNECTED: ConnectionView = {
  status: 'connected',
  lastRefreshAtUtc: NOW,
  nextRefreshAllowedAtUtc: null,
};

function createComposer() {
  let connection: ConnectionView = CONNECTED;
  let pending: PendingTransition | null = null;
  let mode: StoreStatus['mode'] = 'read-write';
  let shortcutStatus: 'registered' | 'conflict' | 'unregistered' = 'registered';
  const warnings = new WarningCollector(10);
  const focus = {
    snapshot: () => ({ revision: 7, focus: null, updatedAtUtc: NOW }),
  };
  const gateway = {
    getConnection: () => connection,
    getCache: () => CACHE,
    hasPat: () => true,
  };
  const store = {
    getScope: () => SCOPE,
    getConfig: () => CONFIG,
    getPendingTransition: () => pending,
    status: (): StoreStatus => ({
      mode,
      schemaVersion: 1,
      lastErrorCode: null,
      retryAtUtc: null,
    }),
  };
  const composer = new SnapshotComposer({
    focus,
    gateway,
    store,
    warnings,
    maxWarnings: 10,
    shortcutStatus: () => shortcutStatus,
  });
  return {
    composer,
    warnings,
    setConnection(next: ConnectionView) {
      connection = next;
    },
    setPending(next: PendingTransition | null) {
      pending = next;
    },
    setMode(next: StoreStatus['mode']) {
      mode = next;
    },
    setShortcutStatus(next: 'registered' | 'conflict' | 'unregistered') {
      shortcutStatus = next;
    },
  };
}

const PENDING: PendingTransition = {
  workItemId: 1,
  fromState: 'New',
  toState: 'Active',
  lastErrorCode: 'ADO_SERVER',
  attempts: 2,
  createdAtUtc: NOW,
  updatedAtUtc: NOW,
};

describe('SnapshotComposer', () => {
  it('composes bar and settings state with independent revisions', () => {
    const harness = createComposer();

    const bar1 = harness.composer.composeBar();
    const bar2 = harness.composer.composeBar();
    const settings = harness.composer.composeSettings();

    expect(bar1.revision).toBe(1);
    expect(bar2.revision).toBe(2);
    expect(settings.revision).toBe(1);
    expect(bar1.scope).toEqual({ organization: 'Contoso', project: 'Portal' });
    expect(bar1.cache.items[0]?.workItemId).toBe(1);
    expect(settings.config).toEqual(CONFIG);
    expect(settings.connection.hasPat).toBe(true);
    expect(settings.warnings).toEqual([]);
  });

  it('returns the focus snapshot in the bar bootstrap', () => {
    const harness = createComposer();
    expect(harness.composer.barBootstrap()).toMatchObject({
      state: { revision: 1 },
      focus: { revision: 7 },
    });
  });

  it('derives connection, pending and store warnings', () => {
    const harness = createComposer();

    harness.setConnection({ ...CONNECTED, status: 'expired' });
    expect(harness.composer.composeBar().warnings[0]).toMatchObject({
      code: 'ADO_UNAUTHORIZED',
      severity: 'error',
      action: 'renew-pat',
    });

    harness.setConnection({ ...CONNECTED, status: 'forbidden' });
    expect(harness.composer.composeBar().warnings[0]).toMatchObject({
      code: 'ADO_FORBIDDEN',
      action: 'open-settings',
    });

    harness.setConnection({ ...CONNECTED, status: 'missing-secret' });
    expect(harness.composer.composeBar().warnings[0]).toMatchObject({
      code: 'ADO_MISSING_SECRET',
      action: 'reconnect',
    });

    harness.setConnection({ ...CONNECTED, status: 'offline' });
    expect(harness.composer.composeBar().warnings[0]).toMatchObject({
      code: 'ADO_OFFLINE',
      action: 'retry',
    });

    harness.setConnection(CONNECTED);
    harness.setPending(PENDING);
    const pendingWarning = harness.composer
      .composeBar()
      .warnings.find((warning) => warning.code === 'ADO_TRANSITION_PENDING');
    expect(pendingWarning).toMatchObject({
      action: 'retry',
      workItemId: 1,
    });

    harness.setPending(null);
    harness.setMode('read-only');
    expect(
      harness.composer.composeBar().warnings.find((warning) => warning.code === 'STORE_READ_ONLY'),
    ).toBeDefined();
  });

  it('drops stale connection warnings after the connection succeeds', () => {
    const harness = createComposer();
    const stale: AdoWarning = {
      code: 'ADO_NOT_CONNECTED',
      severity: 'info',
      message: 'Sem conexão.',
      action: 'reconnect',
    };
    harness.warnings.push([stale]);

    expect(
      harness.composer
        .composeBar()
        .warnings.some((warning) => warning.code === 'ADO_NOT_CONNECTED'),
    ).toBe(false);

    harness.setConnection({ ...CONNECTED, status: 'disconnected' });
    expect(harness.composer.composeBar().warnings).toContainEqual(
      expect.objectContaining({ code: 'ADO_NOT_CONNECTED', action: 'reconnect' }),
    );
  });

  it('surfaces a shortcut conflict until it is resolved', () => {
    const harness = createComposer();

    harness.setShortcutStatus('conflict');
    expect(harness.composer.composeBar().warnings).toContainEqual(
      expect.objectContaining({
        code: 'WINDOW_SHORTCUT_CONFLICT',
        severity: 'warn',
        action: 'open-settings',
      }),
    );

    harness.setShortcutStatus('registered');
    expect(
      harness.composer
        .composeBar()
        .warnings.some((warning) => warning.code === 'WINDOW_SHORTCUT_CONFLICT'),
    ).toBe(false);
  });

  it('merges collected warnings and caps the list', () => {
    const harness = createComposer();
    const warning: AdoWarning = {
      code: 'ADO_RATE_LIMITED',
      severity: 'warn',
      message: 'rate limited',
      action: 'retry',
    };
    harness.warnings.push([warning]);

    expect(harness.composer.composeBar().warnings).toContainEqual(
      expect.objectContaining({ code: 'ADO_RATE_LIMITED' }),
    );

    const many: WarningView[] = Array.from({ length: 12 }, (_, index) => ({
      id: `warning-${index}`,
      code: `WARNING_${index}`,
      severity: 'info',
      message: 'm',
      action: 'none',
    }));
    harness.warnings.push(
      many.map((item) => ({
        code: item.code,
        severity: 'info',
        message: item.message,
        action: 'none',
      })),
    );
    expect(harness.composer.composeBar().warnings).toHaveLength(10);
  });
});
