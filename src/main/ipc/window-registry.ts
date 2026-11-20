import type { WindowRole } from '@shared/contracts/ipc';
import type { WebContentsPort } from './transport';

export interface WindowEntry {
  webContentsId: number;
  role: WindowRole;
  displayId: string | null;
  alive: boolean;
  visible: boolean;
  sender: WebContentsPort;
}

export class WindowRegistry {
  private readonly windows = new Map<number, WindowEntry>();

  register(sender: WebContentsPort, role: WindowRole, displayId: string | null): WindowEntry {
    const entry: WindowEntry = {
      webContentsId: sender.id,
      role,
      displayId,
      alive: true,
      visible: false,
      sender,
    };
    this.windows.set(sender.id, entry);
    return entry;
  }

  unregister(webContentsId: number): WindowEntry | null {
    const entry = this.windows.get(webContentsId) ?? null;
    this.windows.delete(webContentsId);
    return entry;
  }

  markDestroyed(webContentsId: number): void {
    const entry = this.windows.get(webContentsId);
    if (entry) {
      entry.alive = false;
      entry.visible = false;
    }
  }

  setVisible(webContentsId: number, visible: boolean): void {
    const entry = this.windows.get(webContentsId);
    if (entry) {
      entry.visible = visible;
    }
  }

  entryOf(webContentsId: number): WindowEntry | null {
    return this.windows.get(webContentsId) ?? null;
  }

  roleOf(webContentsId: number): WindowRole | null {
    return this.windows.get(webContentsId)?.role ?? null;
  }

  bars(): WindowEntry[] {
    return [...this.windows.values()].filter((entry) => entry.alive && entry.role === 'bar');
  }

  visibleBars(): WindowEntry[] {
    return this.bars().filter((entry) => entry.visible);
  }

  settings(): WindowEntry | null {
    return (
      [...this.windows.values()].find((entry) => entry.alive && entry.role === 'settings') ?? null
    );
  }

  size(): number {
    return this.windows.size;
  }
}
