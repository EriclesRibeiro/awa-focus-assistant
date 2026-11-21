import type { Logger } from '@shared/contracts/logging';
import type { TrayHandle, TrayPort } from './ports';

export interface TrayManagerOptions {
  port: TrayPort;
  iconPath: string;
  logger: Logger;
  onToggleBars: () => void;
  onOpenSettings: () => void;
  onQuit: () => void;
}

export class TrayManager {
  private handle: TrayHandle | null = null;

  constructor(private readonly options: TrayManagerOptions) {}

  create(): void {
    try {
      this.handle = this.options.port.create({
        iconPath: this.options.iconPath,
        tooltip: 'AWA',
        onClick: this.options.onToggleBars,
        items: [
          {
            id: 'toggle',
            label: 'Mostrar/ocultar barras',
            click: this.options.onToggleBars,
          },
          {
            id: 'settings',
            label: 'Configurações',
            click: this.options.onOpenSettings,
          },
          { id: 'quit', label: 'Sair', click: this.options.onQuit },
        ],
      });
      this.options.logger.info('window.tray.created');
    } catch (error) {
      this.handle = null;
      this.options.logger.error('window.tray.failed', {
        code: 'WINDOW_TRAY_FAILED',
        errorName: error instanceof Error ? error.name : 'Unknown',
      });
    }
  }

  destroy(): void {
    this.handle?.destroy();
    this.handle = null;
  }
}
