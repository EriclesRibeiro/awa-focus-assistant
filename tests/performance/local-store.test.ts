import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { NodeFileSystem } from '@main/persistence/file-system';
import { LocalStore } from '@main/persistence/local-store';
import { createStorePaths } from '@main/persistence/paths';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

const SCOPE = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};
const NOW = '2026-11-20T12:00:00.000Z';

interface StoreTimings {
  loadP95: number;
  appendP95: number;
  checkpointP95: number;
}

function buildState() {
  return {
    schemaVersion: 1,
    meta: {
      appVersion: '0.1.0',
      createdAtUtc: NOW,
      updatedAtUtc: NOW,
      lastWriter: 'init',
    },
    scope: SCOPE,
    config: { automationEnabled: true, globalShortcut: null },
    focus: null,
    pendingTransition: null,
    notices: [],
    pendingSessions: [],
  };
}

function buildSessions(count: number) {
  return {
    schemaVersion: 1,
    scopeKey: 'contoso',
    sessions: Array.from({ length: count }, (_, index) => ({
      id: randomUUID(),
      workItemId: (index % 500) + 1,
      startedAtUtc: NOW,
      endedAtUtc: '2026-11-20T12:00:01.000Z',
      durationMs: 1000,
      endReason: 'switch',
    })),
  };
}

async function measureStore(): Promise<StoreTimings> {
  const dir = await mkdtemp(join(tmpdir(), 'awa-store-perf-'));
  const paths = createStorePaths(dir);
  await writeFile(paths.state, JSON.stringify(buildState(), null, 2) + '\n', 'utf8');
  await writeFile(paths.sessions, JSON.stringify(buildSessions(10_000), null, 2) + '\n', 'utf8');
  await writeFile(
    paths.cache,
    JSON.stringify(
      {
        schemaVersion: 1,
        scopeKey: 'contoso',
        projectKey: 'portal',
        fetchedAtUtc: null,
        items: [],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  const timings: number[] = [];
  try {
    for (let run = 0; run < 20; run += 1) {
      const store = new LocalStore({
        fs: new NodeFileSystem(),
        clock: new FakeClock(NOW),
        logger: new RecordingLogger(),
        paths,
        appVersion: '0.1.0',
        exclusive: true,
      });

      const startedAt = performance.now();
      await store.load();
      timings.push(performance.now() - startedAt);
    }

    const store = new LocalStore({
      fs: new NodeFileSystem(),
      clock: new FakeClock(NOW),
      logger: new RecordingLogger(),
      paths,
      appVersion: '0.1.0',
      exclusive: true,
    });
    await store.load();

    const appendTimings: number[] = [];
    for (let index = 0; index < 30; index += 1) {
      const workItemId = index + 1;
      const sessionId = randomUUID();
      const startedAt = performance.now();
      await store.commitFocus({
        focus: {
          workItemId,
          pinnedAtUtc: NOW,
          activeSession: { id: sessionId, workItemId, startedAtUtc: NOW },
          checkpoint: {
            sessionId,
            workItemId,
            atUtc: NOW,
            elapsedMs: 1000,
            suspended: false,
          },
        },
        appendSessions: [
          {
            id: sessionId,
            workItemId,
            startedAtUtc: NOW,
            endedAtUtc: NOW,
            durationMs: 1000,
            endReason: 'switch',
          },
        ],
        reason: 'select',
      });
      appendTimings.push(performance.now() - startedAt);
    }

    const checkpointTimings: number[] = [];
    for (let index = 0; index < 50; index += 1) {
      const startedAt = performance.now();
      await store.commitFocus({
        focus: {
          workItemId: 1,
          pinnedAtUtc: NOW,
          activeSession: {
            id: randomUUID(),
            workItemId: 1,
            startedAtUtc: NOW,
          },
          checkpoint: null,
        },
        appendSessions: [],
        reason: 'checkpoint',
      });
      checkpointTimings.push(performance.now() - startedAt);
    }

    await store.close();

    return {
      loadP95: percentile95(timings),
      appendP95: percentile95(appendTimings),
      checkpointP95: percentile95(checkpointTimings),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('LocalStore performance', () => {
  it('loads 10k sessions within the p95 budget', async () => {
    // Alvos do LLD (persistence.md §9.4): 150/100/20 ms p95 em disco local.
    // O CI usa 25% de tolerância e melhor de 3 rodadas para filtrar stalls
    // transitórios de fsync no runner Windows compartilhado.
    const rounds = process.env['CI'] ? 3 : 1;
    const results: StoreTimings[] = [];
    for (let round = 0; round < rounds; round += 1) {
      results.push(await measureStore());
    }

    const loadP95 = Math.min(...results.map((result) => result.loadP95));
    const appendP95 = Math.min(...results.map((result) => result.appendP95));
    const checkpointP95 = Math.min(...results.map((result) => result.checkpointP95));

    const budgetFactor = process.env['CI'] ? 1.25 : 1;
    const loadBudget = Math.round(150 * budgetFactor);
    const appendBudget = Math.round(100 * budgetFactor);
    const checkpointBudget = Math.round(20 * budgetFactor);
    if (loadP95 > loadBudget || appendP95 > appendBudget || checkpointP95 > checkpointBudget) {
      console.warn('local-store perf', {
        loadP95,
        appendP95,
        checkpointP95,
        budgets: { loadBudget, appendBudget, checkpointBudget },
        rounds: results.map((result) => ({
          loadP95: Math.round(result.loadP95),
          appendP95: Math.round(result.appendP95),
          checkpointP95: Math.round(result.checkpointP95),
        })),
      });
    }

    expect(loadP95).toBeLessThanOrEqual(loadBudget);
    expect(appendP95).toBeLessThanOrEqual(appendBudget);
    expect(checkpointP95).toBeLessThanOrEqual(checkpointBudget);
  });
});

function percentile95(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}
