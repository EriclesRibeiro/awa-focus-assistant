import type { Logger } from '@shared/contracts/logging';
import type { WindowRole } from '@shared/contracts/ipc';
import type { DisplayInfo, WindowBounds } from '@shared/domain/window';
import type { WebContentsPort } from '../ipc/transport';

export type WindowEvent = 'ready-to-show' | 'closed' | 'render-process-gone' | 'unresponsive';

export interface MenuEntry {
  id: string;
  label: string;
  click: () => void;
  separator?: boolean;
}

export interface WindowHandle {
  windowId: number;
  webContents: WebContentsPort;
  load(): void;
  reload(): void;
  show(): void;
  showInactive(): void;
  hide(): void;
  focus(): void;
  isVisible(): boolean;
  isDestroyed(): boolean;
  isMinimized(): boolean;
  setBounds(bounds: WindowBounds): void;
  getBounds(): WindowBounds;
  setContextMenu(items: readonly MenuEntry[]): void;
  on(event: WindowEvent, listener: (...args: never[]) => void): void;
  destroy(): void;
}

export interface WindowFactory {
  createBar(display: DisplayInfo, bounds: WindowBounds): WindowHandle;
  createSettings(width: number, height: number): WindowHandle;
}

export interface ScreenPort {
  getAllDisplays(): DisplayInfo[];
  getPrimaryDisplay(): DisplayInfo;
  onChange(listener: () => void): () => void;
}

export interface ShortcutPort {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  unregisterAll(): void;
}

export interface TrayMenuItem {
  id: string;
  label: string;
  click: () => void;
  separator?: boolean;
}
export interface TrayCreateOptions {
  iconPath: string;
  tooltip: string;
  onClick: () => void;
  items: readonly TrayMenuItem[];
}

export interface TrayHandle {
  destroy(): void;
}

export interface TrayPort {
  create(options: TrayCreateOptions): TrayHandle;
}

export interface WindowRegistryPort {
  registerWindow(sender: WebContentsPort, role: WindowRole, displayId: string | null): void;
  unregisterWindow(webContentsId: number): void;
  setWindowVisible(webContentsId: number, visible: boolean): void;
}

export interface WindowManagerPorts {
  factory: WindowFactory;
  screen: ScreenPort;
  shortcut: ShortcutPort;
  tray: TrayPort;
  registry: WindowRegistryPort;
  logger: Logger;
  clock: { nowMonoMs(): number; nowUtc(): string };
}
