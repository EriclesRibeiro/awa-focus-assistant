import { app } from 'electron';
import { join } from 'node:path';
import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import { resolveWindowConfig, type WindowConfig } from './config';
import { ElectronScreen } from './electron-screen';
import { ElectronShortcut } from './electron-shortcut';
import { ElectronTray } from './electron-tray';
import { ElectronWindowFactory } from './electron-window-factory';
import type { WindowRegistryPort } from './ports';
import { WindowManager } from './window-manager';

export interface CreateWindowManagerOptions {
  logger: Logger;
  clock: Clock;
  registry: WindowRegistryPort;
  onQuit: () => void;
  onBarsVisibilityChanged?: () => void;
}

export interface WindowManagerBundle {
  manager: WindowManager;
  config: WindowConfig;
}

export function createWindowManager(options: CreateWindowManagerOptions): WindowManagerBundle {
  const devRendererUrl = normalizeUrl(process.env['ELECTRON_RENDERER_URL'] ?? null);
  const config = resolveWindowConfig(process.env, {
    preloadPath: join(__dirname, '../preload/index.js'),
    rendererDir: join(__dirname, '../renderer'),
    devRendererUrl,
    trayIconPath: resolveResourcePath('tray.ico'),
    appIconPath: resolveResourcePath('app.ico'),
    partition: 'awa-ui',
  });

  const factory = new ElectronWindowFactory({
    preloadPath: config.preloadPath,
    rendererDir: config.rendererDir,
    devRendererUrl: config.devRendererUrl,
    partition: config.partition,
    alwaysOnTopLevel: config.alwaysOnTopLevel,
    appIconPath: config.appIconPath,
  });

  const manager = new WindowManager({
    factory,
    screen: new ElectronScreen(),
    shortcut: new ElectronShortcut(),
    tray: new ElectronTray(),
    registry: options.registry,
    logger: options.logger.child({ component: 'windows' }),
    clock: options.clock,
    layout: config.layout,
    defaultShortcut: config.defaultShortcut,
    settingsWidth: config.settingsWidth,
    settingsHeight: config.settingsHeight,
    displayDebounceMs: config.displayDebounceMs,
    startupShowTimeoutMs: config.startupShowTimeoutMs,
    trayIconPath: config.trayIconPath,
    onQuit: options.onQuit,
    onBarsVisibilityChanged: options.onBarsVisibilityChanged ?? (() => undefined),
  });

  return { manager, config };
}

function resolveResourcePath(name: string): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, name);
  }
  return join(app.getAppPath(), 'resources', name);
}

function normalizeUrl(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\/$/, '') : null;
}
