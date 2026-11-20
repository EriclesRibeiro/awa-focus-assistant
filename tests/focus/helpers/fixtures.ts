import { randomUUID } from 'node:crypto';
import { FocusEngine } from '@main/focus/focus-engine';
import type { FocusTimings } from '@main/focus/ports';
import type {
  ActiveSessionRef,
  FocusCheckpoint,
  PersistedFocus,
  RestoreInput,
  SelectTaskCommand,
  SessionRecord,
  StoreMode,
} from '@shared/domain/focus';
import { FakeClock } from './fake-clock';
import { FakeTimerPort } from './fake-timer-port';
import { InMemoryFocusStore } from './in-memory-focus-store';
import { RecordingLogger } from './recording-logger';

export const START_UTC = '2026-11-20T12:00:00.000Z';
export const START_MONO_MS = 1000;

export function makeSession(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: randomUUID(),
    workItemId: 1234,
    startedAtUtc: START_UTC,
    endedAtUtc: '2026-11-20T12:01:00.000Z',
    durationMs: 60_000,
    endReason: 'switch',
    ...overrides,
  };
}

export function makeActiveSession(overrides: Partial<ActiveSessionRef> = {}): ActiveSessionRef {
  return {
    id: randomUUID(),
    workItemId: 1234,
    startedAtUtc: START_UTC,
    ...overrides,
  };
}

export function makeCheckpoint(overrides: Partial<FocusCheckpoint> = {}): FocusCheckpoint {
  return {
    sessionId: overrides.sessionId ?? randomUUID(),
    workItemId: 1234,
    atUtc: START_UTC,
    elapsedMs: 60_000,
    suspended: false,
    ...overrides,
  };
}

export function makePersistedFocus(overrides: Partial<PersistedFocus> = {}): PersistedFocus {
  return {
    workItemId: 1234,
    pinnedAtUtc: START_UTC,
    activeSession: null,
    checkpoint: null,
    ...overrides,
  };
}

export function makeRestoreInput(overrides: Partial<RestoreInput> = {}): RestoreInput {
  return {
    focus: null,
    sessions: [],
    storeMode: 'read-write',
    warnings: [],
    ...overrides,
  };
}

export function makeSelectCommand(workItemId: number, commandId = 'cmd-1'): SelectTaskCommand {
  return { workItemId, commandId, source: 'bar' };
}

export interface FocusHarnessOptions {
  timings?: Partial<FocusTimings>;
  mode?: StoreMode;
}

export interface FocusHarness {
  engine: FocusEngine;
  clock: FakeClock;
  timers: FakeTimerPort;
  store: InMemoryFocusStore;
  logger: RecordingLogger;
  advance(ms: number): void;
}

export function createFocusHarness(options: FocusHarnessOptions = {}): FocusHarness {
  const clock = new FakeClock(START_UTC, START_MONO_MS);
  const timers = new FakeTimerPort();
  const store = new InMemoryFocusStore();
  store.mode = options.mode ?? 'read-write';
  const logger = new RecordingLogger();
  const engine = new FocusEngine({
    clock,
    timers,
    store,
    logger,
    timings: options.timings,
  });

  return {
    engine,
    clock,
    timers,
    store,
    logger,
    advance(ms: number) {
      clock.advance(ms);
      timers.advance(ms);
    },
  };
}

export async function restoreHarness(
  harness: FocusHarness,
  overrides: Partial<RestoreInput> = {},
): Promise<void> {
  await harness.engine.restore(makeRestoreInput(overrides));
}
