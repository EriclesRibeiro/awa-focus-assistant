import type { SessionRecord, WorkItemTotal } from '@shared/domain/focus';

export interface ActiveTotalProjection {
  workItemId: number;
  elapsedMs: number;
}

export class FocusTotals {
  private readonly byWorkItem = new Map<number, number>();
  private readonly seen = new Set<string>();

  load(sessions: readonly SessionRecord[]): void {
    this.byWorkItem.clear();
    this.seen.clear();
    for (const session of sessions) {
      this.add(session);
    }
  }

  add(session: SessionRecord): void {
    if (this.seen.has(session.id)) {
      return;
    }
    if (!Number.isSafeInteger(session.durationMs) || session.durationMs < 0) {
      return;
    }

    this.seen.add(session.id);
    const current = this.byWorkItem.get(session.workItemId) ?? 0;
    this.byWorkItem.set(
      session.workItemId,
      Math.min(Number.MAX_SAFE_INTEGER, current + session.durationMs),
    );
  }

  totalFor(workItemId: number, activeElapsedMs = 0): number {
    const historical = this.byWorkItem.get(workItemId) ?? 0;
    const active =
      Number.isSafeInteger(activeElapsedMs) && activeElapsedMs > 0 ? activeElapsedMs : 0;
    return Math.min(Number.MAX_SAFE_INTEGER, historical + active);
  }

  project(workItemIds: readonly number[], active?: ActiveTotalProjection): WorkItemTotal[] {
    return workItemIds.map((workItemId) => ({
      workItemId,
      totalMs: this.totalFor(workItemId, active?.workItemId === workItemId ? active.elapsedMs : 0),
    }));
  }
}
