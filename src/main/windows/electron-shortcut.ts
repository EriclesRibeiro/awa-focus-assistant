import { globalShortcut } from 'electron';
import type { ShortcutPort } from './ports';

export class ElectronShortcut implements ShortcutPort {
  register(accelerator: string, callback: () => void): boolean {
    return globalShortcut.register(accelerator, callback);
  }

  unregister(accelerator: string): void {
    globalShortcut.unregister(accelerator);
  }

  unregisterAll(): void {
    globalShortcut.unregisterAll();
  }
}
