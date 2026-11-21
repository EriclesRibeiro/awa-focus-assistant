import type { Logger } from '@shared/contracts/logging';
import type { WindowBounds } from '@shared/domain/window';
import { WindowError } from './errors';
import type { WindowFactory, WindowHandle } from './ports';

export interface SettingsWindowOptions {
  factory: WindowFactory;
  width: number;
  height: number;
  logger: Logger;
  onCreated: (handle: WindowHandle) => void;
  onClosed: (windowId: number) => void;
}

export class SettingsWindow {
  private handle: WindowHandle | null = null;
  private destroyed = false;

  constructor(private readonly options: SettingsWindowOptions) {}

  get isOpen(): boolean {
    return this.handle !== null && !this.destroyed;
  }

  openOrFocus(bounds?: WindowBounds): void {
    if (this.handle && !this.destroyed) {
      if (bounds) {
        this.handle.setBounds(bounds);
      }
      if (this.handle.isMinimized()) {
        this.handle.show();
      }
      this.handle.show();
      this.handle.focus();
      return;
    }

    try {
      this.handle = this.options.factory.createSettings(this.options.width, this.options.height);
    } catch (error) {
      throw new WindowError('WINDOW_SETTINGS_FAILED', 'Não foi possível abrir Settings.', {
        cause: error,
      });
    }

    this.destroyed = false;
    const handle = this.handle;
    if (bounds) {
      handle.setBounds(bounds);
    }
    this.options.onCreated(handle);
    handle.on('closed', () => {
      if (this.destroyed) {
        return;
      }
      this.destroyed = true;
      this.handle = null;
      this.options.onClosed(handle.windowId);
    });
    handle.load();
    handle.show();
    handle.focus();
    this.options.logger.info('window.settings.opened', {
      windowId: handle.windowId,
    });
  }

  destroy(): void {
    if (!this.handle || this.destroyed) {
      return;
    }
    const handle = this.handle;
    this.destroyed = true;
    this.handle = null;
    handle.destroy();
    this.options.onClosed(handle.windowId);
  }
}
