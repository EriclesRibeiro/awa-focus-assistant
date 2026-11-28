import { z } from 'zod';
import type { AppInfo } from '@shared/contracts/app';
import type { BarBootstrap } from '@shared/contracts/bar';
import type { Logger } from '@shared/contracts/logging';
import type { SettingsState } from '@shared/contracts/settings';
import type { BarAnchor, BarMode } from '@shared/domain/window';
import type {
  CacheView,
  ConnectionView,
  ConnectInput,
  ConnectResult,
  DetailsResult,
  AdoWarning,
  RefreshReason,
  RefreshResult,
} from '@shared/domain/ado';
import type {
  FocusSnapshot,
  FocusWarning,
  ScopeChangeResult,
  SelectTaskCommand,
  SelectTaskResult,
  StoreWarning,
  WorkItemTotal,
} from '@shared/domain/focus';
import type { SecretScope } from '@shared/domain/secret';
import type {
  CommitOutcome,
  PendingTransition,
  PersistedConfig,
  PersistedScope,
  StoreStatus,
} from '@shared/domain/store';
import { errorMessage } from '../azure/errors';
import { createAppInfo } from './app-info';
import { openTokenPage, openWorkItem } from './external-links';
import { IpcFailure } from './ipc-errors';
import type { ChannelDefinition } from './ipc-router';
export interface FocusCommands {
  select(command: SelectTaskCommand): Promise<SelectTaskResult>;
  totalsFor(workItemIds: readonly number[]): WorkItemTotal[];
  snapshot(): FocusSnapshot;
  clearForScopeChange(): Promise<ScopeChangeResult>;
}

export interface GatewayCommands {
  connect(input: ConnectInput): Promise<ConnectResult>;
  renewPat(input: ConnectInput): Promise<ConnectResult>;
  deactivate(): Promise<void>;
  activate(scope: PersistedScope): Promise<void>;
  refreshCache(reason: RefreshReason): Promise<RefreshResult>;
  getDetails(workItemId: number): Promise<DetailsResult>;
  getCache(): CacheView;
  getConnection(): ConnectionView;
  hasPat(): boolean;
  onUserInteraction(reason: 'expand' | 'refresh' | 'select' | 'retry'): Promise<void>;
}

export interface StoreCommands {
  getScope(): PersistedScope | null;
  getConfig(): PersistedConfig;
  getPendingTransition(): PendingTransition | null;
  status(): StoreStatus;
  saveConfig(config: PersistedConfig): Promise<CommitOutcome>;
  changeProject(scope: PersistedScope): Promise<CommitOutcome>;
}

export interface SnapshotComposerPort {
  barBootstrap(): BarBootstrap;
  composeSettings(): SettingsState;
}

export interface WarningSink {
  push(warnings: readonly (AdoWarning | FocusWarning | StoreWarning)[]): void;
}

export interface ChannelDeps {
  focus: FocusCommands;
  gateway: GatewayCommands;
  store: StoreCommands;
  secret: { deletePat(scope: SecretScope): Promise<boolean> };
  composer: SnapshotComposerPort;
  warnings: WarningSink;
  openSettings: (displayId: string | null) => void;
  openExternal: (url: string) => Promise<void>;
  getVersion: () => string;
  getPlatform: () => string;
  onMode: (displayId: string | null, mode: BarMode) => void;
  onSetPaused: (paused: boolean) => Promise<void>;
  onShortcutChange: (accelerator: string | null) => Promise<void>;
  onAnchorChange: (anchor: BarAnchor) => void;
  logger: Logger;
}

export interface ChannelConfig {
  maxTotalsIds: number;
  maxCommandIdChars: number;
  externalAllowedHost: string;
}

export const CHANNEL_NAMES = [
  'bar:getState',
  'focus:select',
  'focus:totals',
  'cache:refresh',
  'details:get',
  'bar:setMode',
  'focus:setPaused',
  'warning:retryTransition',
  'workitem:open',
  'bar:openSettings',
  'settings:getState',
  'settings:connect',
  'settings:renewPat',
  'settings:save',
  'settings:changeProject',
  'settings:changeOrganization',
  'settings:openTokenPage',
  'app:getInfo',
] as const;

const empty = z.strictObject({});
const workItemId = z.number().int().positive();
const commandId = (max: number) => z.string().min(1).max(max);

export function createChannelDefinitions(
  deps: ChannelDeps,
  config: ChannelConfig,
): ChannelDefinition[] {
  const command = commandId(config.maxCommandIdChars);

  const connectSchema = z.strictObject({
    organization: z.string().min(1).max(128),
    project: z.string().min(1).max(256),
    pat: z.string().min(1).max(512),
    commandId: command,
  });

  return [
    {
      name: 'bar:getState',
      roles: ['bar'],
      schema: empty,
      rateClass: 'read',
      handler: () => Promise.resolve(deps.composer.barBootstrap()),
    },
    {
      name: 'focus:select',
      roles: ['bar'],
      schema: z.strictObject({ workItemId, commandId: command }),
      rateClass: 'mutating',
      handler: (_context, request) => {
        const input = request as { workItemId: number; commandId: string };
        return deps.focus.select({
          workItemId: input.workItemId,
          commandId: input.commandId,
          source: 'bar',
        });
      },
    },
    {
      name: 'focus:totals',
      roles: ['bar'],
      schema: z.strictObject({
        workItemIds: z.array(workItemId).min(1).max(config.maxTotalsIds),
      }),
      rateClass: 'read',
      handler: (_context, request) => {
        const input = request as { workItemIds: number[] };
        const ids = [...new Set(input.workItemIds)];
        return Promise.resolve({
          revision: deps.focus.snapshot().revision,
          totals: deps.focus.totalsFor(ids),
        });
      },
    },
    {
      name: 'cache:refresh',
      roles: ['bar'],
      schema: z.strictObject({
        reason: z.enum(['open', 'expand', 'manual']),
      }),
      rateClass: 'mutating',
      handler: async (_context, request) => {
        const input = request as { reason: RefreshReason };
        const result = await deps.gateway.refreshCache(input.reason);
        deps.warnings.push(result.warnings);
        return result;
      },
    },
    {
      name: 'details:get',
      roles: ['bar'],
      schema: z.strictObject({ workItemId }),
      rateClass: 'read',
      handler: async (_context, request) => {
        const input = request as { workItemId: number };
        const result = await deps.gateway.getDetails(input.workItemId);
        if (result.warning) {
          deps.warnings.push([result.warning]);
        }
        return result;
      },
    },
    {
      name: 'bar:setMode',
      roles: ['bar'],
      schema: z.strictObject({ mode: z.enum(['signal', 'panel']) }),
      rateClass: 'mutating',
      handler: async (context, request) => {
        const input = request as { mode: BarMode };
        deps.onMode(context.displayId, input.mode);
        await deps.gateway.onUserInteraction('expand');
        void deps.gateway.refreshCache('expand').catch(() => undefined);
        return { mode: input.mode };
      },
    },
    {
      name: 'focus:setPaused',
      roles: ['bar'],
      schema: z.strictObject({ paused: z.boolean() }),
      rateClass: 'mutating',
      handler: async (_context, request) => {
        const input = request as { paused: boolean };
        await deps.onSetPaused(input.paused);
        return { paused: input.paused };
      },
    },
    {
      name: 'warning:retryTransition',
      roles: ['bar'],
      schema: empty,
      rateClass: 'mutating',
      handler: async () => {
        await deps.gateway.onUserInteraction('retry');
        return { attempted: true };
      },
    },
    {
      name: 'workitem:open',
      roles: ['bar'],
      schema: z.strictObject({ workItemId }),
      rateClass: 'read',
      handler: async (_context, request) => {
        const input = request as { workItemId: number };
        const scope = deps.store.getScope();
        if (!scope) {
          throw new IpcFailure('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
        }
        await openWorkItem(scope, input.workItemId, deps.openExternal, config.externalAllowedHost);
        deps.logger.info('ipc.external.opened', {
          kind: 'workitem',
          workItemId: input.workItemId,
        });
        return { opened: true };
      },
    },
    {
      name: 'bar:openSettings',
      roles: ['bar'],
      schema: empty,
      rateClass: 'read',
      handler: (context) => {
        deps.openSettings(context.displayId);
        return Promise.resolve({ opened: true });
      },
    },
    {
      name: 'settings:getState',
      roles: ['settings'],
      schema: empty,
      rateClass: 'read',
      handler: () => Promise.resolve(deps.composer.composeSettings()),
    },
    {
      name: 'settings:connect',
      roles: ['settings'],
      schema: connectSchema,
      rateClass: 'mutating',
      long: true,
      handler: async (_context, request) => {
        const result = await deps.gateway.connect(request as ConnectInput);
        pushConnectWarnings(deps, result);
        return deps.composer.composeSettings();
      },
    },
    {
      name: 'settings:renewPat',
      roles: ['settings'],
      schema: z.strictObject({
        pat: z.string().min(1).max(512),
        commandId: command,
      }),
      rateClass: 'mutating',
      long: true,
      handler: async (_context, request) => {
        const input = request as { pat: string; commandId: string };
        const scope = deps.store.getScope();
        if (!scope) {
          throw new IpcFailure('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
        }
        const result = await deps.gateway.renewPat({
          organization: scope.organization,
          project: scope.project,
          pat: input.pat,
          commandId: input.commandId,
        });
        pushConnectWarnings(deps, result);
        return deps.composer.composeSettings();
      },
    },
    {
      name: 'settings:save',
      roles: ['settings'],
      schema: z.strictObject({
        automationEnabled: z.boolean().optional(),
        globalShortcut: z.string().min(1).max(64).nullable().optional(),
        barAnchor: z.enum(['top', 'left', 'right']).optional(),
        commandId: command,
      }),
      rateClass: 'mutating',
      handler: async (_context, request) => {
        const input = request as {
          automationEnabled?: boolean;
          globalShortcut?: string | null;
          barAnchor?: BarAnchor;
        };
        const current = deps.store.getConfig();
        const nextShortcut =
          input.globalShortcut === undefined ? current.globalShortcut : input.globalShortcut;
        const shortcutChanged = nextShortcut !== current.globalShortcut;
        const nextAnchor = input.barAnchor ?? current.barAnchor;
        const anchorChanged = nextAnchor !== current.barAnchor;

        if (shortcutChanged) {
          await deps.onShortcutChange(nextShortcut);
        }

        const outcome = await deps.store.saveConfig({
          automationEnabled: input.automationEnabled ?? current.automationEnabled,
          globalShortcut: nextShortcut,
          barAnchor: nextAnchor,
        });
        if (!outcome.persisted) {
          if (shortcutChanged) {
            await deps.onShortcutChange(current.globalShortcut).catch(() => undefined);
          }
          throw new IpcFailure(
            outcome.warning?.code ?? 'STORE_WRITE_FAILED',
            'Não foi possível salvar a configuração.',
            false,
          );
        }
        // Aplicada depois de persistir: o estado publicado já lê a âncora nova do store.
        if (anchorChanged) {
          deps.onAnchorChange(nextAnchor);
        }
        return deps.composer.composeSettings();
      },
    },
    {
      name: 'settings:changeProject',
      roles: ['settings'],
      schema: z.strictObject({
        project: z.string().min(1).max(256),
        commandId: command,
      }),
      rateClass: 'mutating',
      long: true,
      handler: async (_context, request) => {
        const input = request as { project: string };
        const current = deps.store.getScope();
        if (!current) {
          throw new IpcFailure('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
        }

        const cleared = await deps.focus.clearForScopeChange();
        if (!cleared.cleared) {
          throw new IpcFailure(
            cleared.warning?.code ?? 'FOCUS_STORE_READ_ONLY',
            'Não foi possível limpar o foco.',
            true,
          );
        }

        await deps.gateway.deactivate();
        const project = input.project.trim();
        const outcome = await deps.store.changeProject({
          ...current,
          project,
          projectKey: project.toLowerCase(),
        });
        if (!outcome.persisted) {
          throw new IpcFailure(
            outcome.warning?.code ?? 'STORE_WRITE_FAILED',
            'Não foi possível trocar o projeto.',
            true,
          );
        }

        const scope = deps.store.getScope();
        if (scope) {
          await deps.gateway.activate(scope);
          await deps.gateway.refreshCache('manual');
        }
        return deps.composer.composeSettings();
      },
    },
    {
      name: 'settings:changeOrganization',
      roles: ['settings'],
      schema: connectSchema,
      rateClass: 'mutating',
      long: true,
      handler: async (_context, request) => {
        const input = request as ConnectInput;
        const current = deps.store.getScope();
        if (!current) {
          throw new IpcFailure('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
        }

        const cleared = await deps.focus.clearForScopeChange();
        if (!cleared.cleared) {
          throw new IpcFailure(
            cleared.warning?.code ?? 'FOCUS_STORE_READ_ONLY',
            'Não foi possível limpar o foco.',
            true,
          );
        }

        await deps.gateway.deactivate();
        await deps.secret.deletePat({
          organization: current.organization,
          scopeKey: current.scopeKey,
        });
        const result = await deps.gateway.connect(input);
        pushConnectWarnings(deps, result);
        return deps.composer.composeSettings();
      },
    },
    {
      name: 'settings:openTokenPage',
      roles: ['settings'],
      schema: empty,
      rateClass: 'read',
      handler: async () => {
        const scope = deps.store.getScope();
        if (!scope) {
          throw new IpcFailure('ADO_NOT_CONNECTED', errorMessage('ADO_NOT_CONNECTED'), false);
        }
        await openTokenPage(scope.organization, deps.openExternal, config.externalAllowedHost);
        deps.logger.info('ipc.external.opened', { kind: 'token-page' });
        return { opened: true };
      },
    },
    {
      name: 'app:getInfo',
      roles: ['bar', 'settings'],
      schema: empty,
      rateClass: 'read',
      handler: () => {
        const info: AppInfo = createAppInfo(deps.getVersion(), deps.getPlatform());
        return Promise.resolve(info);
      },
    },
  ];
}

function pushConnectWarnings(deps: ChannelDeps, result: ConnectResult): void {
  const warnings = [...result.refresh.warnings];
  if (result.warning) {
    warnings.push(result.warning);
  }
  deps.warnings.push(warnings);
}
