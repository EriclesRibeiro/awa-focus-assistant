import type { AdoWarning } from '@shared/domain/ado';
import type { FocusWarning, StoreWarning } from '@shared/domain/focus';
import type { WarningView } from '@shared/contracts/bar';

export class WarningCollector {
  private readonly items = new Map<string, WarningView>();

  constructor(private readonly max = 10) {}

  push(warnings: readonly (AdoWarning | FocusWarning | StoreWarning)[]): void {
    for (const warning of warnings) {
      const view = toWarningView(warning);
      this.items.delete(view.id);
      this.items.set(view.id, view);
    }

    while (this.items.size > this.max) {
      const oldest = this.items.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.items.delete(oldest);
    }
  }

  list(): WarningView[] {
    return [...this.items.values()];
  }

  clear(): void {
    this.items.clear();
  }
}

function toWarningView(warning: AdoWarning | FocusWarning | StoreWarning): WarningView {
  if ('action' in warning) {
    return {
      id: warning.workItemId !== undefined ? `${warning.code}:${warning.workItemId}` : warning.code,
      code: warning.code,
      severity: warning.severity,
      message: warning.message,
      action: warning.action,
      ...(warning.workItemId !== undefined ? { workItemId: warning.workItemId } : {}),
    };
  }

  if ('message' in warning) {
    return {
      id: warning.code,
      code: warning.code,
      severity: warning.severity,
      message: warning.message,
      action: 'none',
    };
  }

  return {
    id: warning.code,
    code: warning.code,
    severity: warning.severity,
    message: storeWarningMessage(warning.code),
    action: 'none',
  };
}

function storeWarningMessage(code: string): string {
  if (code === 'STORE_READ_ONLY') {
    return 'O armazenamento local está em modo somente leitura.';
  }
  if (code === 'STORE_OUTBOX_PENDING') {
    return 'Há sessões pendentes de gravação.';
  }
  return 'Aviso do armazenamento local.';
}
