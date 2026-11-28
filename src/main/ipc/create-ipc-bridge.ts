import type { IpcMain } from 'electron';
import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { WindowRole } from '@shared/contracts/ipc';
import type { AdoWarning } from '@shared/domain/ado';
import type { FocusSnapshot, FocusTick, FocusWarning, StoreWarning } from '@shared/domain/focus';
import type { SecretScope } from '@shared/domain/secret';
import type { ShortcutStatus } from '@shared/domain/window';
import type { BarAnchor, BarMode } from '@shared/domain/window';
import {
  CHANNEL_NAMES,
  createChannelDefinitions,
  type ChannelDeps,
  type FocusCommands,
  type GatewayCommands,
  type StoreCommands,
} from './channels';
import { resolveIpcConfig } from './config';
import { ElectronIpcTransport } from './electron-transport';
import { EventPublisher } from './event-publisher';
import { InFlight } from './in-flight';
import { IpcRouter } from './ipc-router';
import { RateLimiter } from './rate-limit';
import { SecurityPolicy } from './security-policy';
import { SenderValidator } from './sender';
import {
  SnapshotComposer,
  type FocusReader,
  type GatewayReader,
  type StoreReader,
} from './snapshot-composer';
import type { WebContentsPort } from './transport';
import { WarningCollector } from './warnings';
import { WindowRegistry } from './window-registry';

export interface CreateIpcBridgeOptions {
  ipcMain: Pick<IpcMain, 'handle'>;
  focus: FocusCommands & FocusReader;
  gateway: GatewayCommands & GatewayReader & { setStateListener(listener: () => void): void };
  store: StoreCommands & StoreReader;
  secret: { deletePat(scope: SecretScope): Promise<boolean> };
  logger: Logger;
  clock: Clock;
  env: NodeJS.ProcessEnv;
  devRendererUrl: string | null;
  openSettings: (displayId: string | null) => void;
  openExternal: (url: string) => Promise<void>;
  getVersion: () => string;
  getPlatform: () => string;
  onMode?: (displayId: string | null, mode: BarMode) => void;
  onSetPaused?: (paused: boolean) => Promise<void>;
  onAnchorChange?: (anchor: BarAnchor) => void;
  onShortcutChange?: (accelerator: string | null) => Promise<void>;
  getShortcutStatus?: () => ShortcutStatus;
}

export interface IpcBridge {
  registerWindow(sender: WebContentsPort, role: WindowRole, displayId: string | null): void;
  unregisterWindow(webContentsId: number): void;
  setWindowVisible(webContentsId: number, visible: boolean): void;
  publishSnapshot(snapshot: FocusSnapshot): void;
  publishTick(tick: FocusTick): void;
  publishWarning(warning: FocusWarning): void;
  pushWarnings(warnings: readonly (AdoWarning | FocusWarning | StoreWarning)[]): void;
  publishState(): void;
  flush(): void;
  shutdown(): void;
  channels(): readonly string[];
}

export function createIpcBridge(options: CreateIpcBridgeOptions): IpcBridge {
  const config = resolveIpcConfig(options.env, options.devRendererUrl);
  const logger = options.logger.child({ component: 'ipc' });
  const registry = new WindowRegistry();
  const policy = new SecurityPolicy({ devOrigin: config.devRendererOrigin });
  const validator = new SenderValidator(registry, policy);
  const limiter = new RateLimiter({
    readPerSec: config.readPerSec,
    readBurst: config.readBurst,
    mutatingPerSec: config.mutatingPerSec,
    mutatingBurst: config.mutatingBurst,
  });
  const inFlight = new InFlight();
  const warnings = new WarningCollector(config.maxWarnings);
  const composer = new SnapshotComposer({
    focus: options.focus,
    gateway: options.gateway,
    store: options.store,
    warnings,
    maxWarnings: config.maxWarnings,
    shortcutStatus: options.getShortcutStatus ?? (() => 'unregistered'),
  });
  const publisher = new EventPublisher({
    registry,
    composer,
    logger,
    debounceMs: config.stateDebounceMs,
  });
  const deps: ChannelDeps = {
    focus: options.focus,
    gateway: options.gateway,
    store: options.store,
    secret: options.secret,
    composer,
    warnings,
    openSettings: options.openSettings,
    openExternal: options.openExternal,
    getVersion: options.getVersion,
    getPlatform: options.getPlatform,
    onMode: options.onMode ?? (() => undefined),
    onSetPaused: options.onSetPaused ?? (() => Promise.resolve()),
    onAnchorChange: options.onAnchorChange ?? (() => undefined),
    onShortcutChange: options.onShortcutChange ?? (() => Promise.resolve()),
    logger,
  };
  const definitions = createChannelDefinitions(deps, {
    maxTotalsIds: config.maxTotalsIds,
    maxCommandIdChars: config.maxCommandIdChars,
    externalAllowedHost: config.externalAllowedHost,
  });
  const router = new IpcRouter({
    definitions,
    registry,
    validator,
    limiter,
    inFlight,
    logger,
    clock: options.clock,
    maxPayloadBytes: config.maxPayloadBytes,
    busyRetryMs: config.busyRetryMs,
  });
  const transport = new ElectronIpcTransport(options.ipcMain);

  for (const definition of definitions) {
    transport.register(definition.name, (event, payload) =>
      router.handle(event, definition.name, payload),
    );
  }

  options.gateway.setStateListener(() => {
    publisher.publishState();
  });

  return {
    registerWindow(sender, role, displayId) {
      registry.register(sender, role, displayId);
      logger.debug('ipc.window.registered', { role, displayId });
    },
    unregisterWindow(webContentsId) {
      const entry = registry.unregister(webContentsId);
      if (entry) {
        logger.debug('ipc.window.destroyed', { role: entry.role });
      }
    },
    setWindowVisible(webContentsId, visible) {
      registry.setVisible(webContentsId, visible);
    },
    publishSnapshot(snapshot) {
      publisher.publishSnapshot(snapshot);
    },
    publishTick(tick) {
      publisher.publishTick(tick);
    },
    publishWarning(warning) {
      warnings.push([warning]);
      publisher.publishWarning(warning);
      publisher.publishState();
    },
    pushWarnings(nextWarnings) {
      warnings.push(nextWarnings);
      publisher.publishState();
    },
    publishState() {
      publisher.publishState();
    },
    flush() {
      publisher.flush();
    },
    shutdown() {
      publisher.shutdown();
    },
    channels() {
      return CHANNEL_NAMES;
    },
  };
}
