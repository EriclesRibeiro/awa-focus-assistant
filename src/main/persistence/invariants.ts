import type { CachedWorkItem, Notice, PersistedScope } from '@shared/domain/store';
import type { SessionRecord } from '@shared/domain/focus';
import { cachedWorkItemSchema, sessionRecordSchema } from './schema';

export function normalizeScope(scope: PersistedScope): PersistedScope {
  return {
    ...scope,
    scopeKey: scope.organization.trim().toLowerCase(),
    projectKey: scope.project.trim().toLowerCase(),
  };
}

export function sameOrganization(left: PersistedScope | null, right: PersistedScope): boolean {
  return left?.scopeKey === right.scopeKey;
}

export function mergeSessions(
  primary: readonly SessionRecord[],
  secondary: readonly SessionRecord[],
): { sessions: SessionRecord[]; duplicates: number } {
  const byId = new Map<string, SessionRecord>();

  for (const session of primary) {
    if (!byId.has(session.id)) {
      byId.set(session.id, session);
    }
  }

  let duplicates = 0;
  for (const session of secondary) {
    if (byId.has(session.id)) {
      duplicates += 1;
      continue;
    }
    byId.set(session.id, session);
  }

  return { sessions: [...byId.values()], duplicates };
}

export function sortSessions(sessions: readonly SessionRecord[]): SessionRecord[] {
  return [...sessions].sort((left, right) => {
    const byStarted = left.startedAtUtc.localeCompare(right.startedAtUtc);
    return byStarted !== 0 ? byStarted : left.id.localeCompare(right.id);
  });
}

export interface SessionValidation {
  sessions: SessionRecord[];
  invalid: number;
  duplicates: number;
  wallClockAnomalies: number;
  tooManyInvalid: boolean;
}

export function validateSessions(raw: readonly unknown[]): SessionValidation {
  const valid: SessionRecord[] = [];
  let invalid = 0;
  let wallClockAnomalies = 0;

  for (const item of raw) {
    const parsed = sessionRecordSchema.safeParse(item);
    if (!parsed.success) {
      invalid += 1;
      continue;
    }
    if (Date.parse(parsed.data.endedAtUtc) < Date.parse(parsed.data.startedAtUtc)) {
      wallClockAnomalies += 1;
    }
    valid.push(parsed.data);
  }

  const threshold = Math.max(20, Math.ceil(raw.length * 0.1));
  const merged = mergeSessions(valid, []);

  return {
    sessions: sortSessions(merged.sessions),
    invalid,
    duplicates: valid.length - merged.sessions.length,
    wallClockAnomalies,
    tooManyInvalid: invalid > threshold,
  };
}

export interface CacheValidation {
  items: CachedWorkItem[];
  invalid: number;
  duplicates: number;
  tooManyInvalid: boolean;
}

export function validateCache(raw: readonly unknown[], maxItems: number): CacheValidation {
  const byId = new Map<number, CachedWorkItem>();
  let invalid = 0;
  let duplicates = 0;

  for (const item of raw) {
    const parsed = cachedWorkItemSchema.safeParse(item);
    if (!parsed.success) {
      invalid += 1;
      continue;
    }
    if (byId.has(parsed.data.workItemId)) {
      duplicates += 1;
    }
    byId.set(parsed.data.workItemId, parsed.data);
  }

  const threshold = Math.max(10, Math.ceil(raw.length * 0.1));
  const sorted = [...byId.values()].sort((left, right) => {
    const leftTime = left.changedAtUtc ? Date.parse(left.changedAtUtc) : 0;
    const rightTime = right.changedAtUtc ? Date.parse(right.changedAtUtc) : 0;
    if (leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    return left.workItemId - right.workItemId;
  });
  const kept = sorted.slice(0, maxItems).sort((left, right) => left.workItemId - right.workItemId);

  return {
    items: kept,
    invalid,
    duplicates,
    tooManyInvalid: invalid > threshold,
  };
}

export function capNotices(notices: readonly Notice[], maxItems: number): Notice[] {
  const sorted = [...notices].sort((left, right) => {
    const byCreated = left.createdAtUtc.localeCompare(right.createdAtUtc);
    return byCreated !== 0 ? byCreated : left.id.localeCompare(right.id);
  });
  return sorted.slice(Math.max(0, sorted.length - maxItems));
}
