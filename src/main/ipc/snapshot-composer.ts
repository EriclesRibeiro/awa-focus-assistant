import type { CacheView, ConnectionView } from '@shared/domain/ado';
import type { FocusSnapshot } from '@shared/domain/focus';
import type {
  PendingTransition,
  PersistedConfig,
  PersistedScope,
  StoreStatus,
} from '@shared/domain/store';
import type { ShortcutStatus } from '@shared/domain/window';
import type {
  BarBootstrap,
  BarState,
  PendingTransitionView,
  WarningView,
} from '@shared/contracts/bar';
import type { SettingsState } from '@shared/contracts/settings';
import { errorMessage } from '../azure/errors';
import type { WarningCollector } from './warnings';

export interface FocusReader {
  snapshot(): FocusSnapshot;
}

export interface GatewayReader {
  getConnection(): ConnectionView;
  getCache(): CacheView;
  hasPat(): boolean;
}

export interface StoreReader {
  getScope(): PersistedScope | null;
  getConfig(): PersistedConfig;
  getPendingTransition(): PendingTransition | null;
  status(): StoreStatus;
}

export interface SnapshotComposerOptions {
  focus: FocusReader;
  gateway: GatewayReader;
  store: StoreReader;
  warnings: WarningCollector;
  maxWarnings: number;
  shortcutStatus: () => ShortcutStatus;
}

const CONNECTION_WARNING_STATUS: Record<string, ConnectionView['status']> = {
  ADO_NOT_CONNECTED: 'disconnected',
  ADO_OFFLINE: 'offline',
  ADO_UNAUTHORIZED: 'expired',
  ADO_FORBIDDEN: 'forbidden',
  ADO_MISSING_SECRET: 'missing-secret',
};

export class SnapshotComposer {
  private barRevision = 0;
  private settingsRevision = 0;

  constructor(private readonly options: SnapshotComposerOptions) {}

  composeBar(): BarState {
    const common = this.common();
    return {
      revision: ++this.barRevision,
      scope: common.scope,
      connection: common.connection,
      cache: this.options.gateway.getCache(),
      pendingTransition: common.pendingTransition,
      warnings: common.warnings,
      anchor: this.options.store.getConfig().barAnchor,
    };
  }

  composeSettings(): SettingsState {
    const common = this.common();
    return {
      revision: ++this.settingsRevision,
      scope: common.scope,
      config: this.options.store.getConfig(),
      connection: {
        ...common.connection,
        hasPat: this.options.gateway.hasPat(),
      },
      pendingTransition: common.pendingTransition,
      warnings: common.warnings,
    };
  }

  barBootstrap(): BarBootstrap {
    return {
      state: this.composeBar(),
      focus: this.options.focus.snapshot(),
    };
  }

  private common(): {
    scope: { organization: string; project: string } | null;
    connection: ConnectionView;
    pendingTransition: PendingTransitionView | null;
    warnings: WarningView[];
  } {
    const scope = this.options.store.getScope();
    const connection = this.options.gateway.getConnection();
    const pending = this.options.store.getPendingTransition();

    return {
      scope: scope ? { organization: scope.organization, project: scope.project } : null,
      connection,
      pendingTransition: pending
        ? {
            workItemId: pending.workItemId,
            toState: pending.toState,
            attempts: pending.attempts,
            lastErrorCode: pending.lastErrorCode,
            updatedAtUtc: pending.updatedAtUtc,
          }
        : null,
      warnings: this.mergeWarnings(connection, pending),
    };
  }

  private mergeWarnings(
    connection: ConnectionView,
    pending: PendingTransition | null,
  ): WarningView[] {
    const merged = new Map<string, WarningView>();

    for (const warning of connectionWarnings(connection.status)) {
      merged.set(warning.id, warning);
    }

    if (pending) {
      const warning: WarningView = {
        id: `ADO_TRANSITION_PENDING:${pending.workItemId}`,
        code: 'ADO_TRANSITION_PENDING',
        severity: 'warn',
        message: 'Transição de estado pendente.',
        action: 'retry',
        workItemId: pending.workItemId,
      };
      merged.set(warning.id, warning);
    }

    if (this.options.store.status().mode === 'read-only') {
      const warning: WarningView = {
        id: 'STORE_READ_ONLY',
        code: 'STORE_READ_ONLY',
        severity: 'warn',
        message: 'O armazenamento local está em modo somente leitura.',
        action: 'none',
      };
      merged.set(warning.id, warning);
    }

    if (this.options.shortcutStatus() === 'conflict') {
      const warning: WarningView = {
        id: 'WINDOW_SHORTCUT_CONFLICT',
        code: 'WINDOW_SHORTCUT_CONFLICT',
        severity: 'warn',
        message: 'O atalho global não pôde ser registrado. Escolha outro em Settings.',
        action: 'open-settings',
      };
      merged.set(warning.id, warning);
    }

    for (const warning of this.options.warnings.list()) {
      const expectedStatus = CONNECTION_WARNING_STATUS[warning.code];
      if (expectedStatus && expectedStatus !== connection.status) {
        continue;
      }
      merged.delete(warning.id);
      merged.set(warning.id, warning);
    }

    while (merged.size > this.options.maxWarnings) {
      const oldest = merged.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      merged.delete(oldest);
    }

    return [...merged.values()];
  }
}

function connectionWarnings(status: ConnectionView['status']): WarningView[] {
  if (status === 'expired') {
    return [
      {
        id: 'ADO_UNAUTHORIZED',
        code: 'ADO_UNAUTHORIZED',
        severity: 'error',
        message: errorMessage('ADO_UNAUTHORIZED'),
        action: 'renew-pat',
      },
    ];
  }
  if (status === 'forbidden') {
    return [
      {
        id: 'ADO_FORBIDDEN',
        code: 'ADO_FORBIDDEN',
        severity: 'error',
        message: errorMessage('ADO_FORBIDDEN'),
        action: 'open-settings',
      },
    ];
  }
  if (status === 'missing-secret') {
    return [
      {
        id: 'ADO_MISSING_SECRET',
        code: 'ADO_MISSING_SECRET',
        severity: 'error',
        message: errorMessage('ADO_MISSING_SECRET'),
        action: 'reconnect',
      },
    ];
  }
  if (status === 'offline') {
    return [
      {
        id: 'ADO_OFFLINE',
        code: 'ADO_OFFLINE',
        severity: 'warn',
        message: errorMessage('ADO_OFFLINE'),
        action: 'retry',
      },
    ];
  }
  return [];
}
