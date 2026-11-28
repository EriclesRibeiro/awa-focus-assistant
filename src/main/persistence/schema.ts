import { z } from 'zod';

export const CURRENT_SCHEMA_VERSION = 1;
export const MAX_SESSION_DURATION_MS = 365 * 24 * 60 * 60 * 1000;

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isoUtc = z.string().regex(ISO_UTC, 'Data ISO-8601 UTC inválida');
const uuid = z.string().regex(UUID, 'UUID inválido');
const workItemId = z
  .number()
  .int()
  .positive()
  .refine((value) => Number.isSafeInteger(value), 'workItemId inseguro');
const durationMs = z.number().int().min(0).max(MAX_SESSION_DURATION_MS);

export const persistedScopeSchema = z.strictObject({
  organization: z.string().min(1).max(128),
  project: z.string().min(1).max(256),
  scopeKey: z.string().min(1).max(128),
  projectKey: z.string().min(1).max(256),
});

export const persistedConfigSchema = z.strictObject({
  automationEnabled: z.boolean(),
  globalShortcut: z.string().min(1).max(64).nullable(),
  // Default cobre estados gravados antes da âncora existir.
  barAnchor: z.enum(['top', 'left', 'right']).default('top'),
});

export const activeSessionRefSchema = z.strictObject({
  id: uuid,
  workItemId,
  startedAtUtc: isoUtc,
});

export const focusCheckpointSchema = z.strictObject({
  sessionId: uuid,
  workItemId,
  atUtc: isoUtc,
  elapsedMs: durationMs,
  suspended: z.boolean(),
});

export const persistedFocusSchema = z.strictObject({
  workItemId,
  pinnedAtUtc: isoUtc,
  activeSession: activeSessionRefSchema.nullable(),
  checkpoint: focusCheckpointSchema.nullable(),
});

export const sessionRecordSchema = z.strictObject({
  id: uuid,
  workItemId,
  startedAtUtc: isoUtc,
  endedAtUtc: isoUtc,
  durationMs,
  endReason: z.enum(['switch', 'app-exit', 'crash-recovery', 'scope-change']),
});

export const pendingTransitionSchema = z.strictObject({
  workItemId,
  fromState: z.string().min(1).max(64),
  toState: z.string().min(1).max(64),
  lastErrorCode: z.string().min(1).max(64),
  attempts: z.number().int().min(1),
  createdAtUtc: isoUtc,
  updatedAtUtc: isoUtc,
});

export const noticeSchema = z.strictObject({
  id: uuid,
  code: z.string().min(1).max(64),
  severity: z.enum(['info', 'warn', 'error']),
  createdAtUtc: isoUtc,
  dismissedAtUtc: isoUtc.nullable(),
  context: z
    .strictObject({
      workItemId: workItemId.optional(),
      errorCode: z.string().min(1).max(64).optional(),
    })
    .optional(),
});

export const cachedWorkItemSchema = z.strictObject({
  workItemId,
  title: z.string().min(1).max(512),
  state: z.string().min(1).max(64),
  category: z.enum(['Proposed', 'InProgress', 'Resolved', 'Completed', 'Removed', 'Unknown']),
  workItemType: z.string().min(1).max(64),
  url: z
    .string()
    .max(2048)
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === 'https:' &&
          (url.hostname === 'dev.azure.com' || url.hostname.endsWith('.visualstudio.com'))
        );
      } catch {
        return false;
      }
    }, 'URL do Azure DevOps inválida'),
  changedAtUtc: isoUtc.nullable(),
});

export const stateDocSchema = z.strictObject({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  meta: z.strictObject({
    appVersion: z.string().min(1).max(32),
    createdAtUtc: isoUtc,
    updatedAtUtc: isoUtc,
    lastWriter: z.enum(['focus', 'config', 'transition', 'notices', 'recovery', 'outbox', 'init']),
  }),
  scope: persistedScopeSchema.nullable(),
  config: persistedConfigSchema,
  focus: persistedFocusSchema.nullable(),
  pendingTransition: pendingTransitionSchema.nullable(),
  notices: z.array(noticeSchema),
  pendingSessions: z.array(sessionRecordSchema),
});

export const sessionsDocSchema = z.strictObject({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  scopeKey: z.string().min(1).max(128),
  sessions: z.array(z.unknown()),
});

export const cacheDocSchema = z.strictObject({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  scopeKey: z.string().min(1).max(128),
  projectKey: z.string().min(1).max(256),
  fetchedAtUtc: isoUtc.nullable(),
  items: z.array(z.unknown()),
});

export type StateDoc = z.infer<typeof stateDocSchema>;
export type SessionsDoc = z.infer<typeof sessionsDocSchema>;
export type CacheDoc = z.infer<typeof cacheDocSchema>;
