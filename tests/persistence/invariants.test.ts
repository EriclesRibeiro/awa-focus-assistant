import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  capNotices,
  mergeSessions,
  normalizeScope,
  sameOrganization,
  sortSessions,
  validateCache,
  validateSessions,
} from '@main/persistence/invariants';
import type { CachedWorkItem, Notice, PersistedScope } from '@shared/domain/store';
import { makeSession } from '../focus/helpers/fixtures';

const scope: PersistedScope = {
  organization: '  Contoso  ',
  project: ' Portal ',
  scopeKey: 'wrong',
  projectKey: 'wrong',
};

function cached(workItemId: number, changedAtUtc: string | null = null): CachedWorkItem {
  return {
    workItemId,
    title: `Task ${workItemId}`,
    state: 'Active',
    category: 'InProgress',
    workItemType: 'Task',
    url: `https://dev.azure.com/contoso/Portal/_workitems/edit/${workItemId}`,
    changedAtUtc,
  };
}

describe('persistence invariants', () => {
  it('normalizes and compares scopes', () => {
    const normalized = normalizeScope(scope);
    expect(normalized).toMatchObject({
      organization: '  Contoso  ',
      project: ' Portal ',
      scopeKey: 'contoso',
      projectKey: 'portal',
    });
    expect(sameOrganization(normalized, normalized)).toBe(true);
    expect(sameOrganization(null, normalized)).toBe(false);
  });

  it('merges sessions with primary precedence', () => {
    const first = makeSession({ id: 'same', durationMs: 10 });
    const duplicate = makeSession({ id: 'same', durationMs: 99 });
    const second = makeSession({ id: 'other', durationMs: 20 });

    const result = mergeSessions([first], [duplicate, second]);

    expect(result.duplicates).toBe(1);
    expect(result.sessions).toEqual([first, second]);
  });

  it('sorts sessions by start and id', () => {
    const late = makeSession({ id: 'b', startedAtUtc: '2026-11-20T12:02:00.000Z' });
    const earlyB = makeSession({ id: 'b', startedAtUtc: '2026-11-20T12:01:00.000Z' });
    const earlyA = makeSession({ id: 'a', startedAtUtc: '2026-11-20T12:01:00.000Z' });

    expect(sortSessions([late, earlyB, earlyA])).toEqual([earlyA, earlyB, late]);
  });

  it('validates sessions partially and detects systemic corruption', () => {
    const valid = makeSession({ id: randomUUID() });
    const invalid = { ...valid, id: 'invalid', durationMs: -1 };
    const partial = validateSessions([valid, invalid]);
    expect(partial.invalid).toBe(1);
    expect(partial.tooManyInvalid).toBe(false);
    expect(partial.sessions).toHaveLength(1);

    const systemic = validateSessions(Array.from({ length: 30 }, () => invalid));
    expect(systemic.tooManyInvalid).toBe(true);
  });

  it('detects wall clock anomalies without dropping the session', () => {
    const session = makeSession({
      startedAtUtc: '2026-11-20T12:10:00.000Z',
      endedAtUtc: '2026-11-20T12:00:00.000Z',
    });
    const result = validateSessions([session]);

    expect(result.sessions).toHaveLength(1);
    expect(result.wallClockAnomalies).toBe(1);
  });

  it('validates, deduplicates and caps cache items', () => {
    const items = [
      cached(1, '2026-11-20T12:00:00.000Z'),
      cached(1, '2026-11-20T12:05:00.000Z'),
      { ...cached(2), description: 'secret' },
      cached(3, null),
      cached(4, '2026-11-20T12:10:00.000Z'),
    ];

    const result = validateCache(items, 2);

    expect(result.duplicates).toBe(1);
    expect(result.invalid).toBe(1);
    expect(result.tooManyInvalid).toBe(false);
    expect(result.items).toHaveLength(2);
    expect(result.items.map((item) => item.workItemId).sort()).toEqual([1, 4]);
    expect(result.items.find((item) => item.workItemId === 1)?.changedAtUtc).toBe(
      '2026-11-20T12:05:00.000Z',
    );
  });

  it('empties a cache when more than 10% of items are invalid', () => {
    const invalid = Array.from({ length: 12 }, (_, index) => ({
      ...cached(index + 1),
      description: 'forbidden',
    }));

    const result = validateCache(invalid, 5000);

    expect(result.tooManyInvalid).toBe(true);
    expect(result.items).toEqual([]);
  });

  it('keeps the most recent notices', () => {
    const notices: Notice[] = Array.from({ length: 5 }, (_, index) => ({
      id: `notice-${index}`,
      code: `code-${index}`,
      severity: 'info',
      createdAtUtc: `2026-11-20T12:0${index}:00.000Z`,
      dismissedAtUtc: null,
    }));

    expect(capNotices(notices, 3).map((notice) => notice.code)).toEqual([
      'code-2',
      'code-3',
      'code-4',
    ]);
  });
});
