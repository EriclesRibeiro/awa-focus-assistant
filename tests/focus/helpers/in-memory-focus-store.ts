import type { CommitOutcome, FocusCommit, FocusStorePort, StoreStatus } from '@main/focus/ports';
import type { PersistedFocus, SessionRecord, StoreMode, StoreWarning } from '@shared/domain/focus';

export class InMemoryFocusStore implements FocusStorePort {
  mode: StoreMode = 'read-write';
  schemaVersion = 1;
  lastErrorCode: string | null = null;
  retryAtUtc: string | null = null;
  focus: PersistedFocus | null = null;
  readonly sessions = new Map<string, SessionRecord>();
  readonly commits: FocusCommit[] = [];
  delayNext = false;
  failNext = false;
  noWarningFailure = false;
  appendFailsNext = false;
  throwNext = false;
  throwValue: unknown = new Error('store boom');
  private readonly pending: Array<() => void> = [];

  status(): StoreStatus {
    return {
      mode: this.mode,
      schemaVersion: this.schemaVersion,
      lastErrorCode: this.lastErrorCode,
      retryAtUtc: this.retryAtUtc,
    };
  }

  async commitFocus(change: FocusCommit): Promise<CommitOutcome> {
    this.commits.push(change);

    if (this.delayNext) {
      this.delayNext = false;
      await new Promise<void>((resolve) => {
        this.pending.push(resolve);
      });
    }

    if (this.throwNext) {
      this.throwNext = false;
      throw this.throwValue;
    }

    if (this.mode === 'read-only') {
      const warning = this.warning('STORE_READ_ONLY', 'warn');
      this.lastErrorCode = warning.code;
      return {
        persisted: false,
        stateWritten: false,
        mode: this.mode,
        warning,
      };
    }

    if (this.failNext) {
      this.failNext = false;
      const warning = this.noWarningFailure
        ? undefined
        : this.warning('STORE_WRITE_FAILED', 'error');
      this.noWarningFailure = false;
      if (warning) {
        this.lastErrorCode = warning.code;
      }
      return {
        persisted: false,
        stateWritten: false,
        mode: this.mode,
        warning,
      };
    }

    this.focus = change.focus ? structuredClone(change.focus) : null;
    const appendFails = this.appendFailsNext;
    this.appendFailsNext = false;
    if (!appendFails) {
      for (const session of change.appendSessions) {
        this.sessions.set(session.id, { ...session });
      }
    }

    const warning = appendFails ? this.warning('STORE_OUTBOX_PENDING', 'warn') : undefined;
    if (warning) {
      this.lastErrorCode = warning.code;
    }

    return {
      persisted: !appendFails,
      stateWritten: true,
      mode: this.mode,
      warning,
    };
  }

  flushPending(): void {
    const pending = this.pending.splice(0);
    for (const resolve of pending) {
      resolve();
    }
  }

  private warning(code: string, severity: StoreWarning['severity']): StoreWarning {
    return {
      code,
      severity,
      atUtc: new Date().toISOString(),
    };
  }
}
