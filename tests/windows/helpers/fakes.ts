import type { WebContentsPort } from '@main/ipc/transport';
import type { DisplayInfo, WindowBounds } from '@shared/domain/window';
import type {
  MenuEntry,
  ShortcutPort,
  TrayCreateOptions,
  TrayHandle,
  TrayPort,
  WindowEvent,
  WindowFactory,
  WindowHandle,
} from '@main/windows/ports';

let nextWindowId = 1;

export class FakeWindow implements WindowHandle {
  readonly windowId: number;
  readonly webContents: WebContentsPort;
  readonly sent: Array<{ channel: string; payload: unknown }> = [];
  readonly listeners = new Map<WindowEvent, Array<(...args: never[]) => void>>();
  bounds: WindowBounds;
  visible = false;
  destroyed = false;
  minimized = false;
  loaded = false;
  reloadCount = 0;
  contextMenu: readonly MenuEntry[] = [];
  displayId: string | null = null;

  constructor(
    readonly role: 'bar' | 'settings',
    bounds: WindowBounds,
  ) {
    this.windowId = nextWindowId++;
    this.bounds = { ...bounds };
    this.webContents = {
      id: this.windowId,
      mainFrame: {
        url:
          role === 'bar' ? 'http://localhost:5173/bar.html' : 'http://localhost:5173/settings.html',
        routingId: this.windowId,
      },
      isDestroyed: () => this.destroyed,
      send: (channel, payload) => {
        this.sent.push({ channel, payload });
      },
    };
  }

  load(): void {
    this.loaded = true;
  }

  reload(): void {
    this.reloadCount += 1;
  }

  show(): void {
    this.visible = true;
  }

  showInactive(): void {
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }

  focus(): void {
    this.focused = true;
  }

  focused = false;

  isVisible(): boolean {
    return this.visible;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isMinimized(): boolean {
    return this.minimized;
  }

  setBounds(bounds: WindowBounds): void {
    this.bounds = { ...bounds };
  }

  getBounds(): WindowBounds {
    return { ...this.bounds };
  }

  setContextMenu(items: readonly MenuEntry[]): void {
    this.contextMenu = items;
  }

  on(event: WindowEvent, listener: (...args: never[]) => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }

  emit(event: WindowEvent, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      (listener as (...values: unknown[]) => void)(...args);
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.visible = false;
    this.emit('closed');
  }
}

export class FakeWindowFactory implements WindowFactory {
  readonly bars: FakeWindow[] = [];
  readonly settings: FakeWindow[] = [];
  failBar = false;
  failNextBar = false;

  createBar(display: DisplayInfo, bounds: WindowBounds): FakeWindow {
    if (this.failBar || this.failNextBar) {
      this.failNextBar = false;
      throw new Error('bar creation failed');
    }
    const window = new FakeWindow('bar', bounds);
    window.displayId = display.id;
    this.bars.push(window);
    return window;
  }

  createSettings(width: number, height: number): FakeWindow {
    const window = new FakeWindow('settings', {
      x: 0,
      y: 0,
      width,
      height,
    });
    this.settings.push(window);
    return window;
  }
}

export class FakeScreen {
  private listeners: Array<() => void> = [];

  constructor(private displays: DisplayInfo[]) {}

  getAllDisplays(): DisplayInfo[] {
    return [...this.displays];
  }

  getPrimaryDisplay(): DisplayInfo {
    return this.displays.find((display) => display.primary) ?? this.displays[0]!;
  }

  onChange(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  setDisplays(next: DisplayInfo[], emit = true): void {
    this.displays = [...next];
    if (emit) {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }
}

export class FakeShortcut implements ShortcutPort {
  readonly registered = new Map<string, () => void>();
  readonly attempts: string[] = [];
  failNextRegister = false;
  failAll = false;
  throwOnRegister = false;

  register(accelerator: string, callback: () => void): boolean {
    this.attempts.push(accelerator);
    if (this.throwOnRegister) {
      throw new Error('shortcut registration threw');
    }
    if (this.failAll) {
      return false;
    }
    if (this.failNextRegister) {
      this.failNextRegister = false;
      return false;
    }
    if (this.registered.has(accelerator)) {
      return false;
    }
    this.registered.set(accelerator, callback);
    return true;
  }

  unregister(accelerator: string): void {
    this.registered.delete(accelerator);
  }

  unregisterAll(): void {
    this.registered.clear();
  }

  trigger(accelerator: string): void {
    this.registered.get(accelerator)?.();
  }

  hold(accelerator: string): void {
    this.registered.set(accelerator, () => undefined);
  }
}

export class FakeTray implements TrayPort {
  created: TrayCreateOptions | null = null;
  handle: TrayHandle | null = null;
  fail = false;

  create(options: TrayCreateOptions): TrayHandle {
    if (this.fail) {
      throw new Error('tray failed');
    }
    this.created = options;
    this.handle = { destroy: () => undefined };
    return this.handle;
  }

  clickItem(id: string): void {
    this.created?.items.find((item) => item.id === id)?.click();
  }
}

export class FakeWindowRegistry {
  readonly entries = new Map<
    number,
    { role: 'bar' | 'settings'; displayId: string | null; visible: boolean }
  >();

  registerWindow(
    sender: WebContentsPort,
    role: 'bar' | 'settings',
    displayId: string | null,
  ): void {
    this.entries.set(sender.id, { role, displayId, visible: false });
  }

  unregisterWindow(webContentsId: number): void {
    this.entries.delete(webContentsId);
  }

  setWindowVisible(webContentsId: number, visible: boolean): void {
    const entry = this.entries.get(webContentsId);
    if (entry) {
      entry.visible = visible;
    }
  }

  visibleBars(): number[] {
    return [...this.entries.entries()]
      .filter(([, entry]) => entry.role === 'bar' && entry.visible)
      .map(([id]) => id);
  }
}

export function display(id: string, overrides: Partial<DisplayInfo> = {}): DisplayInfo {
  return {
    id,
    primary: id === '1',
    scaleFactor: 1,
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    ...overrides,
  };
}
