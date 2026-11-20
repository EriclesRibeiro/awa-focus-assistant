import { app, BrowserWindow, ipcMain, Menu, powerMonitor, screen } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Disposable } from '@shared/domain/focus';
import type { AzureDevOpsGateway } from './azure/gateway';
import { createAppLogger } from './bootstrap/create-logger';
import { createAzureGateway } from './bootstrap/create-gateway';
import { createSecretStore } from './bootstrap/create-secret-store';
import { NodeTimerPort } from './bootstrap/node-timer-port';
import { SystemClock } from './bootstrap/system-clock';
import { runSecretSmoke } from './diagnostics/secret-smoke';
import { FocusEngine } from './focus/focus-engine';
import { registerIpcHandlers } from './ipc/register';
import type { AwaLogger } from './logging/logger';
import { NodeFileSystem } from './persistence/file-system';
import { LocalStore } from './persistence/local-store';
import { createStorePaths } from './persistence/paths';
import type { SecretStore } from './secrets/secret-store';

const APP_ID = 'com.ericles.awa';
const BAR_WIDTH = 460;
const BAR_HEIGHT = 56;
const BAR_TOP_OFFSET = 20;
const SETTINGS_WIDTH = 520;
const SETTINGS_HEIGHT = 600;
const UI_PARTITION = 'awa-ui';

interface AppServices {
  logger: AwaLogger;
  clock: SystemClock;
  store: LocalStore;
  engine: FocusEngine;
  secretStore: SecretStore;
  gateway: AzureDevOpsGateway;
  focusSubscription: Disposable;
}

let barWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let services: AppServices | null = null;
let appLogger: AwaLogger | null = null;
let shuttingDown = false;

function rendererDevUrl(page: 'bar' | 'settings'): string | null {
  const base = process.env['ELECTRON_RENDERER_URL'];
  return base ? `${base}/${page}.html` : null;
}

function loadRenderer(window: BrowserWindow, page: 'bar' | 'settings'): void {
  const url = rendererDevUrl(page);
  if (url) {
    void window.loadURL(url);
    return;
  }

  void window.loadFile(join(__dirname, `../renderer/${page}.html`));
}

function barBounds(): Electron.Rectangle {
  const { workArea } = screen.getPrimaryDisplay();
  return {
    x: Math.round(workArea.x + (workArea.width - BAR_WIDTH) / 2),
    y: workArea.y + BAR_TOP_OFFSET,
    width: BAR_WIDTH,
    height: BAR_HEIGHT,
  };
}

function uiWebPreferences(): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webviewTag: false,
    partition: UI_PARTITION,
  };
}

function createBarWindow(): BrowserWindow {
  const window = new BrowserWindow({
    ...barBounds(),
    title: 'AWA',
    frame: false,
    transparent: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    thickFrame: false,
    show: false,
    backgroundColor: '#0F141A',
    webPreferences: uiWebPreferences(),
  });

  window.once('ready-to-show', () => {
    window.show();
  });
  window.on('closed', () => {
    barWindow = null;
  });
  loadRenderer(window, 'bar');
  return window;
}

function createSettingsWindow(): BrowserWindow {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return settingsWindow;
  }

  const window = new BrowserWindow({
    width: SETTINGS_WIDTH,
    height: SETTINGS_HEIGHT,
    useContentSize: true,
    title: 'AWA — Settings',
    resizable: false,
    minimizable: false,
    maximizable: false,
    show: false,
    backgroundColor: '#080B0F',
    webPreferences: uiWebPreferences(),
  });

  window.once('ready-to-show', () => {
    window.show();
  });
  window.on('closed', () => {
    settingsWindow = null;
  });
  loadRenderer(window, 'settings');
  settingsWindow = window;
  return window;
}

function installNavigationGuards(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, url) => {
      if (url !== contents.getURL()) {
        event.preventDefault();
      }
    });
  });
}

function focusBar(): void {
  if (!barWindow || barWindow.isDestroyed()) {
    barWindow = createBarWindow();
    return;
  }

  if (barWindow.isMinimized()) {
    barWindow.restore();
  }
  barWindow.show();
  barWindow.focus();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
  const focusSubscription = engine.on('sessionStarted', (event) => {
    gateway.onFocusStarted(event);
  });

  const scope = store.getScope();
  if (scope) {
    await gateway.activate(scope);
  }

  powerMonitor.on('suspend', () => {
    void engine.suspend().catch((error: unknown) => {
      logger.error('focus.suspend.failed', { error: errorMessage(error) });
    });
  });
  powerMonitor.on('resume', () => {
    void engine.resume().catch((error: unknown) => {
      logger.error('focus.resume.failed', { error: errorMessage(error) });
    });
  });

  return {
    logger,
    clock,
    store,
    engine,
    secretStore,
    gateway,
    focusSubscription,
  };
}

async function shutdownAndQuit(): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  const current = services;

  try {
    current?.focusSubscription.dispose();
  } catch (error) {
    appLogger?.error('focus.subscription.dispose.failed', { error: errorMessage(error) });
  }

  try {
    await current?.gateway.shutdown();
  } catch (error) {
    appLogger?.error('ado.shutdown.failed', { error: errorMessage(error) });
  }

  try {
    await current?.engine.shutdown();
  } catch (error) {
    appLogger?.error('focus.shutdown.failed', { error: errorMessage(error) });
  }

  try {
    await current?.store.close();
  } catch (error) {
    appLogger?.error('store.close.failed', { error: errorMessage(error) });
  }

  try {
    await appLogger?.close();
  } catch (error) {
    process.stderr.write(`awa: log close failed: ${errorMessage(error)}\n`);
  }

  services = null;
  app.quit();
}

function startApp(): void {
  const hasSingleInstanceLock = app.requestSingleInstanceLock();

  if (!hasSingleInstanceLock) {
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    focusBar();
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
      app.setAppUserModelId(APP_ID);
      Menu.setApplicationMenu(null);
      installNavigationGuards();

      try {
        services = await initializeServices(logger, clock);
      } catch (error) {
        logger.error('focus.bootstrap.failed', { error: errorMessage(error) });
      }

      registerIpcHandlers(ipcMain, {
        getVersion: () => app.getVersion(),
        getPlatform: () => process.platform,
        openSettings: () => {
          createSettingsWindow();
        },
      });
      barWindow = createBarWindow();
    })
    .catch((error: unknown) => {
      logger.error('app.ready.failed', { error: errorMessage(error) });
    });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', (event) => {
    if (shuttingDown) {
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
