import { describe, expect, it } from 'vitest';
import {
  cachedWorkItemSchema,
  sessionRecordSchema,
  stateDocSchema,
} from '@main/persistence/schema';

const session = {
  id: '0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10',
  workItemId: 1234,
  startedAtUtc: '2026-11-20T12:00:00.000Z',
  endedAtUtc: '2026-11-20T12:01:00.000Z',
  durationMs: 60_000,
  endReason: 'switch',
};

const cached = {
  workItemId: 1234,
  title: 'Task',
  state: 'Active',
  category: 'InProgress',
  workItemType: 'Task',
  url: 'https://dev.azure.com/contoso/Portal/_workitems/edit/1234',
  changedAtUtc: null,
};

describe('persistence schemas', () => {
  it('accepts a valid session and rejects invalid fields', () => {
    expect(sessionRecordSchema.safeParse(session).success).toBe(true);
    expect(sessionRecordSchema.safeParse({ ...session, durationMs: -1 }).success).toBe(false);
    expect(sessionRecordSchema.safeParse({ ...session, endReason: 'other' }).success).toBe(false);
    expect(sessionRecordSchema.safeParse({ ...session, unknown: true }).success).toBe(false);
  });

  it('accepts a valid cache item and rejects forbidden metadata', () => {
    expect(cachedWorkItemSchema.safeParse(cached).success).toBe(true);
    expect(cachedWorkItemSchema.safeParse({ ...cached, description: 'secret' }).success).toBe(
      false,
    );
    expect(cachedWorkItemSchema.safeParse({ ...cached, url: 'http://example.com' }).success).toBe(
      false,
    );
    expect(
      cachedWorkItemSchema.safeParse({ ...cached, url: 'https://evil.example/x' }).success,
    ).toBe(false);
  });

  it('rejects a state document with a forbidden field', () => {
    const state = {
      schemaVersion: 1,
      meta: {
        appVersion: '0.1.0',
        createdAtUtc: '2026-11-20T12:00:00.000Z',
        updatedAtUtc: '2026-11-20T12:00:00.000Z',
        lastWriter: 'init',
      },
      scope: null,
      config: { automationEnabled: true, globalShortcut: null },
      focus: null,
      pendingTransition: null,
      notices: [],
      pendingSessions: [],
    };

    expect(stateDocSchema.safeParse(state).success).toBe(true);
    expect(stateDocSchema.safeParse({ ...state, pat: 'secret' }).success).toBe(false);
  });
});
