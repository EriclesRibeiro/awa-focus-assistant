import { BrowserWindow, Menu } from 'electron';
import { join } from 'node:path';
import type { DisplayInfo, WindowBounds } from '@shared/domain/window';
import type { WebContentsPort } from '../ipc/transport';
import type { MenuEntry, WindowEvent, WindowFactory, WindowHandle } from './ports';

export interface ElectronWindowFactoryOptions {
  preloadPath: string;
  rendererDir: string;
  devRendererUrl: string | null;
  partition: string;
  alwaysOnTopLevel: string;
  appIconPath: string;
}

export class ElectronWindowFactory implements WindowFactory {
  constructor(private readonly options: ElectronWindowFactoryOptions) {}

  createBar(display: DisplayInfo, bounds: WindowBounds): WindowHandle {
    void display;
    const window = new BrowserWindow({
      ...toRect(bounds),
      title: 'AWA',
      icon: this.options.appIconPath,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: true,
      thickFrame: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: this.webPreferences(),
    });
    this.applyAlwaysOnTop(window);
    return new ElectronWindowHandle(window, this.options, 'bar');
  }

  createSettings(width: number, height: number): WindowHandle {
    const window = new BrowserWindow({
      width,
      height,
      useContentSize: true,
      title: 'AWA — Settings',
      icon: this.options.appIconPath,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      transparent: true,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: this.webPreferences(),
    });
    return new ElectronWindowHandle(window, this.options, 'settings');
  }

  private applyAlwaysOnTop(window: BrowserWindow): void {
    const level = this.options.alwaysOnTopLevel;
    if (level === 'screen-saver') {
      window.setAlwaysOnTop(true, 'screen-saver');
      return;
    }
    window.setAlwaysOnTop(true);
  }

  private webPreferences(): Electron.WebPreferences {
    return {
      preload: this.options.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      partition: this.options.partition,
      devTools: this.options.devRendererUrl !== null,
    };
  }
}

class ElectronWindowHandle implements WindowHandle {
  readonly windowId: number;
  readonly webContents: WebContentsPort;
  private contextMenu: Menu | null = null;
  private contextMenuBound = false;

  constructor(
    private readonly window: BrowserWindow,
    private readonly options: ElectronWindowFactoryOptions,
    private readonly page: 'bar' | 'settings',
  ) {
    this.windowId = window.webContents.id;
    const contents = window.webContents;
    this.webContents = {
      id: contents.id,
      mainFrame: contents.mainFrame
        ? {
            url: contents.mainFrame.url,
            routingId: contents.mainFrame.routingId,
          }
        : null,
      isDestroyed: () => contents.isDestroyed(),
      send: (channel, payload) => {
        if (!contents.isDestroyed()) {
          contents.send(channel, payload);
        }
      },
    };
  }

  load(): void {
    const base = this.options.devRendererUrl;
    if (base) {
      void this.window
        .loadURL(`${base.replace(/\/$/, '')}/${this.page}.html`)
        .catch(() => undefined);
      return;
    }
    void this.window
      .loadFile(join(this.options.rendererDir, `${this.page}.html`))
      .catch(() => undefined);
  }

  reload(): void {
    this.window.webContents.reload();
  }

  show(): void {
    this.window.show();
  }

  showInactive(): void {
    this.window.showInactive();
  }

  hide(): void {
    this.window.hide();
  }

  focus(): void {
    this.window.focus();
  }

  isVisible(): boolean {
    return this.window.isVisible();
  }

  isDestroyed(): boolean {
    return this.window.isDestroyed();
  }

  isMinimized(): boolean {
    return this.window.isMinimized();
  }

  setBounds(bounds: WindowBounds): void {
    this.window.setBounds(toRect(bounds));
  }

  getBounds(): WindowBounds {
    const bounds = this.window.getBounds();
    return {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    };
  }

  setContextMenu(items: readonly MenuEntry[]): void {
    this.contextMenu = Menu.buildFromTemplate(
      items.map((item) =>
        item.separator
          ? { type: 'separator' as const }
          : { id: item.id, label: item.label, click: item.click },
      ),
    );

    if (this.contextMenuBound) {
      return;
    }
    this.contextMenuBound = true;
    this.window.webContents.on('context-menu', (_event, params) => {
      void params;
      if (this.window.isDestroyed() || !this.contextMenu) {
        return;
      }
      this.contextMenu.popup({ window: this.window });
    });
  }

  on(event: WindowEvent, listener: (...args: never[]) => void): void {
    const emit = (...args: unknown[]): void => {
      (listener as (...values: unknown[]) => void)(...args);
    };

    switch (event) {
      case 'ready-to-show':
        this.window.once('ready-to-show', () => emit());
        break;
      case 'closed':
        this.window.on('closed', () => emit());
        break;
      case 'render-process-gone':
        this.window.webContents.on('render-process-gone', (_event, details) => emit(details));
        break;
      case 'unresponsive':
        this.window.webContents.on('unresponsive', () => emit());
        break;
    }
  }

  destroy(): void {
    if (!this.window.isDestroyed()) {
      this.window.destroy();
    }
  }
}

function toRect(bounds: WindowBounds): Electron.Rectangle {
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(1, Math.round(bounds.width)),
    height: Math.max(1, Math.round(bounds.height)),
  };
}
