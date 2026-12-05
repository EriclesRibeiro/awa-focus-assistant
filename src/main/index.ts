import { app, ipcMain, Menu, powerMonitor, session, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import type { Disposable } from '@shared/domain/focus';
import type { AzureDevOpsGateway } from './azure/gateway';
import { createAppLogger } from './bootstrap/create-logger';
import { createAzureGateway } from './bootstrap/create-gateway';
import { createSecretStore } from './bootstrap/create-secret-store';
import { NodeTimerPort } from './bootstrap/node-timer-port';
import { SystemClock } from './bootstrap/system-clock';
import { runSecretSmoke } from './diagnostics/secret-smoke';
import { FocusEngine } from './focus/focus-engine';
import { createIpcBridge, type IpcBridge } from './ipc/create-ipc-bridge';
import { applySessionSecurity, installAppSecurity } from './ipc/electron-security';
import type { AwaLogger } from './logging/logger';
import { NodeFileSystem } from './persistence/file-system';
import { LocalStore } from './persistence/local-store';
import { createStorePaths } from './persistence/paths';
import type { SecretStore } from './secrets/secret-store';
import { createWindowManager } from './windows/create-window-manager';
import { WindowError } from './windows/errors';
import { ShutdownCoordinator } from './windows/lifecycle';
import { acquireSingleInstance } from './windows/single-instance';
import type { WindowManager } from './windows/window-manager';

const APP_ID = 'com.ericles.awa';

interface AppServices {
  logger: AwaLogger;
  clock: SystemClock;
  store: LocalStore;
  engine: FocusEngine;
  secretStore: SecretStore;
  gateway: AzureDevOpsGateway;
  ipcBridge: IpcBridge;
  focusSubscriptions: Disposable[];
  windowManager: WindowManager;
  shutdownTimeoutMs: number;
}

let services: AppServices | null = null;
let appLogger: AwaLogger | null = null;
let shuttingDown = false;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function uiPartition(): string {
  return process.env['AWA_UI_PARTITION']?.trim() || 'awa-ui';
}

async function initializeServices(logger: AwaLogger, clock: SystemClock): Promise<AppServices> {
  const timers = new NodeTimerPort();
  const store = new LocalStore({
    fs: new NodeFileSystem(),
    clock,
    logger: logger.child({ component: 'store' }),
    paths: createStorePaths(app.getPath('userData')),
    appVersion: app.getVersion(),
    exclusive: true,
  });

  const loaded = await store.load();
  const engine = new FocusEngine({
    clock,
    timers,
    store,
    logger: logger.child({ component: 'focus' }),
  });

  await engine.restore({
    focus: loaded.state.focus,
    sessions: loaded.sessions,
    storeMode: loaded.status.mode,
    warnings: loaded.warnings,
  });

  void store.flushOutbox().catch((error: unknown) => {
    logger.error('store.outbox.flush.failed', { error: errorMessage(error) });
  });

  const secretStore = createSecretStore({ logger, clock, env: process.env });
  const gateway = createAzureGateway({
    store,
    focus: engine,
    secretStore,
    logger,
    clock,
    env: process.env,
    appVersion: app.getVersion(),
  });

  let windowManager: WindowManager | null = null;
  // Pausa do usuário não é a mesma coisa que suspensão do sistema: o resume do powerMonitor
  // não deve despausar uma sessão que o usuário pausou de propósito.
  let userPaused = false;

  const ipcBridge = createIpcBridge({
    ipcMain,
    focus: engine,
    gateway,
    store,
    secret: { deletePat: (scope) => secretStore.deletePat(scope) },
    logger,
    clock,
    env: process.env,
    devRendererUrl: process.env['ELECTRON_RENDERER_URL'] ?? null,
    openSettings: (displayId) => {
      if (!windowManager) {
        throw new WindowError('WINDOW_SETTINGS_FAILED', 'Gerenciador de janelas indisponível.');
      }
      windowManager.openSettings(displayId);
    },
    openExternal: async (url) => {
      await shell.openExternal(url);
    },
    getVersion: () => app.getVersion(),
    getPlatform: () => process.platform,
    getShortcutStatus: () => windowManager?.shortcutState().status ?? 'unregistered',
    onMode: (displayId, mode) => {
      if (!displayId || !windowManager) {
        throw new WindowError('WINDOW_NOT_FOUND', 'Barra não encontrada.');
      }
      windowManager.setExpanded(displayId, mode === 'panel');
    },
    onAnchorChange: (anchor) => {
      windowManager?.setAnchor(anchor);
    },
    onSetPaused: async (paused) => {
      userPaused = paused;
      if (paused) {
        await engine.suspend();
      } else {
        await engine.resume();
      }
    },
    onShortcutChange: async (accelerator) => {
      if (!windowManager) {
        throw new WindowError('WINDOW_SHORTCUT_CONFLICT', 'Gerenciador de janelas indisponível.');
      }
      await windowManager.changeShortcut(accelerator);
      ipcBridge.publishState();
    },
  });

  const windowBundle = createWindowManager({
    logger,
    clock,
    registry: ipcBridge,
    onQuit: () => {
      app.quit();
    },
    onBarsVisibilityChanged: () => {
      ipcBridge.publishState();
    },
  });
  windowManager = windowBundle.manager;
  windowManager.setSessionActive(engine.snapshot().focus !== null);

  const focusSubscriptions: Disposable[] = [
    engine.on('sessionStarted', (event) => {
      gateway.onFocusStarted(event);
    }),
    engine.on('snapshot', (snapshot) => {
      ipcBridge.publishSnapshot(snapshot);
      windowManager?.setSessionActive(snapshot.focus !== null);
    }),
    engine.on('tick', (tick) => {
      ipcBridge.publishTick(tick);
    }),
    engine.on('warning', (warning) => {
      ipcBridge.publishWarning(warning);
    }),
  ];
  ipcBridge.pushWarnings(loaded.warnings);

  powerMonitor.on('suspend', () => {
    void engine.suspend().catch((error: unknown) => {
      logger.error('focus.suspend.failed', { error: errorMessage(error) });
    });
  });
  powerMonitor.on('resume', () => {
    if (userPaused) {
      return;
    }
    void engine.resume().catch((error: unknown) => {
      logger.error('focus.resume.failed', { error: errorMessage(error) });
    });
  });
  powerMonitor.on('lock-screen', () => {
    logger.debug('window.power.lock');
  });
  powerMonitor.on('unlock-screen', () => {
    logger.debug('window.power.unlock');
  });
  const shutdownMonitor = powerMonitor as unknown as {
    on(event: 'shutdown', listener: (event?: { preventDefault(): void }) => void): void;
  };
  shutdownMonitor.on('shutdown', (event) => {
    if (shuttingDown) {
      return;
    }
    event?.preventDefault();
    void shutdownAndQuit();
  });

  return {
    logger,
    clock,
    store,
    engine,
    secretStore,
    gateway,
    ipcBridge,
    focusSubscriptions,
    windowManager: windowBundle.manager,
    shutdownTimeoutMs: windowBundle.config.shutdownTimeoutMs,
  };
}

async function shutdownAndQuit(): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  const current = services;
  const logger = current?.logger ?? appLogger;
  if (!logger) {
    app.exit(0);
    return;
  }

  const coordinator = new ShutdownCoordinator({
    timeoutMs: current?.shutdownTimeoutMs ?? 2000,
    logger,
    clock: current?.clock ?? new SystemClock(),
    steps: [
      {
        name: 'ipc',
        run: () => {
          current?.ipcBridge.shutdown();
        },
      },
      {
        name: 'focus.subscriptions',
        run: () => {
          for (const subscription of current?.focusSubscriptions ?? []) {
            subscription.dispose();
          }
        },
      },
      {
        name: 'focus',
        run: async () => {
          await current?.engine.shutdown();
        },
      },
      {
        name: 'gateway',
        run: async () => {
          await current?.gateway.shutdown();
        },
      },
      {
        name: 'store',
        run: async () => {
          await current?.store.close();
        },
      },
      {
        name: 'windows',
        run: async () => {
          await current?.windowManager.shutdown();
        },
      },
    ],
  });

  const result = await coordinator.run();
  logger.info('window.shutdown.completed', {
    durationMs: result.durationMs,
    persisted: !result.timedOut && result.failures.length === 0,
    timedOut: result.timedOut,
  });

  try {
    await logger.close();
  } catch (error) {
    process.stderr.write(`awa: log close failed: ${errorMessage(error)}\n`);
  }

  services = null;
  app.exit(0);
}

function startApp(): void {
  if (!acquireSingleInstance(app)) {
    return;
  }

  app.on('second-instance', () => {
    services?.windowManager.onSecondInstance();
  });

  const clock = new SystemClock();
  const logger = createAppLogger({
    userDataDir: app.getPath('userData'),
    appVersion: app.getVersion(),
    env: process.env,
    clock,
    pid: process.pid,
  });
  appLogger = logger;

  void app
    .whenReady()
    .then(async () => {
      // Em dev, um AppUserModelID proprio evita que a barra de tarefas agrupe a janela com a
      // instalacao publicada e herde o icone dela pelo cache do shell.
      app.setAppUserModelId(app.isPackaged ? APP_ID : `${APP_ID}.dev`);
      Menu.setApplicationMenu(null);
      installAppSecurity(app);
      applySessionSecurity(session.fromPartition(uiPartition()));

      try {
        services = await initializeServices(logger, clock);
        await services.windowManager.start(services.store.getConfig().globalShortcut);
        const scope = services.store.getScope();
        if (scope) {
          await services.gateway.activate(scope);
        }
      } catch (error) {
        logger.error('focus.bootstrap.failed', { error: errorMessage(error) });
      }
    })
    .catch((error: unknown) => {
      logger.error('app.ready.failed', { error: errorMessage(error) });
    });

  app.on('window-all-closed', () => {
    // O app vive na bandeja; fechar todas as janelas não encerra o processo.
  });

  app.on('before-quit', (event) => {
    if (shuttingDown) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    void shutdownAndQuit();
  });
}

async function runPackagedSecretSmoke(outputPath: string): Promise<void> {
  try {
    const result = await runSecretSmoke();
    writeFileSync(outputPath, JSON.stringify(result, null, 2), 'utf8');
    app.exit(result.ok ? 0 : 1);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      writeFileSync(outputPath, JSON.stringify({ ok: false, error: message }, null, 2), 'utf8');
    } catch {
      // Sem arquivo de resultado, o exit code ainda sinaliza a falha.
    }
    app.exit(1);
  }
}

const secretSmokeArg = process.argv.find((arg) => arg.startsWith('--secret-smoke='));

if (secretSmokeArg) {
  void runPackagedSecretSmoke(secretSmokeArg.slice('--secret-smoke='.length));
} else {
  startApp();
}
