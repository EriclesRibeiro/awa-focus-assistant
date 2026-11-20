import { app, BrowserWindow, ipcMain, Menu, screen } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runSecretSmoke } from './diagnostics/secret-smoke';
import { registerIpcHandlers } from './ipc/register';

const APP_ID = 'com.ericles.awa';
const BAR_WIDTH = 460;
const BAR_HEIGHT = 56;
const BAR_TOP_OFFSET = 20;
const SETTINGS_WIDTH = 520;
const SETTINGS_HEIGHT = 600;
const UI_PARTITION = 'awa-ui';

let barWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;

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

function startApp(): void {
  const hasSingleInstanceLock = app.requestSingleInstanceLock();

  if (!hasSingleInstanceLock) {
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    focusBar();
  });

  void app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID);
    Menu.setApplicationMenu(null);
    installNavigationGuards();
    registerIpcHandlers(ipcMain, {
      getVersion: () => app.getVersion(),
      getPlatform: () => process.platform,
      openSettings: () => {
        createSettingsWindow();
      },
    });
    barWindow = createBarWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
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
