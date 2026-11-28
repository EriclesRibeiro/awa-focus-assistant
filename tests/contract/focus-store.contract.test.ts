import { describe, expect, it } from 'vitest';
import type { FocusStorePort } from '@main/focus/ports';
import type { SessionRecord } from '@shared/domain/focus';
import type { PersistedScope } from '@shared/domain/store';
import { InMemoryFocusStore } from '../focus/helpers/in-memory-focus-store';
import { makeActiveSession, makeCheckpoint, makeSession } from '../focus/helpers/fixtures';
import { createTempStore, readJson } from '../persistence/helpers/temp-store';

const SCOPE: PersistedScope = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};
const CONFIG = {
  automationEnabled: true,
  globalShortcut: null,
  barAnchor: 'top',
} as const;
const NOW = '2026-11-20T12:00:00.000Z';

interface ContractHarness {
  store: FocusStorePort;
  sessions(): Promise<SessionRecord[]>;
  cleanup(): Promise<void>;
}

interface ContractCase {
  name: string;
  create: () => Promise<ContractHarness>;
}

const cases: ContractCase[] = [
  {
    name: 'InMemoryFocusStore',
    create: () => {
      const store = new InMemoryFocusStore();
      return Promise.resolve({
        store,
        sessions: () => Promise.resolve([...store.sessions.values()]),
        cleanup: () => Promise.resolve(),
      });
    },
  },
  {
    name: 'LocalStore',
    create: async () => {
      const harness = await createTempStore();
      await harness.store.load();
      await harness.store.initialize(SCOPE, CONFIG);
      return {
        store: harness.store,
        sessions: async () => {
          const persisted = (await readJson(harness.paths.sessions)) as {
            sessions: SessionRecord[];
          };
          return persisted.sessions;
        },
        cleanup: () => harness.cleanup(),
      };
    },
  },
];

describe.each(cases)('FocusStorePort contract: $name', (testCase) => {
  it('commits focus and deduplicates the same session', async () => {
    const harness = await testCase.create();
    try {
      const active = makeActiveSession({ workItemId: 1234 });
      const session = makeSession({
        id: active.id,
        workItemId: 1234,
        durationMs: 1000,
      });
      const focus = {
        workItemId: 1234,
        pinnedAtUtc: NOW,
        activeSession: active,
        checkpoint: makeCheckpoint({
          sessionId: active.id,
          workItemId: 1234,
          elapsedMs: 1000,
        }),
      };

      const first = await harness.store.commitFocus({
        focus,
        appendSessions: [session],
        reason: 'select',
      });
      expect(first).toMatchObject({
        persisted: true,
        stateWritten: true,
        mode: 'read-write',
      });
      expect(await harness.sessions()).toHaveLength(1);

      const second = await harness.store.commitFocus({
        focus,
        appendSessions: [session],
        reason: 'checkpoint',
      });
      expect(second.stateWritten).toBe(true);
      expect(await harness.sessions()).toHaveLength(1);
      expect(harness.store.status().mode).toBe('read-write');
    } finally {
      await harness.cleanup();
    }
  });
});
