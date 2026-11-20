import { Menu, Tray } from 'electron';
import { existsSync } from 'node:fs';
import { WindowError } from './errors';
import type { TrayCreateOptions, TrayHandle, TrayPort } from './ports';

export class ElectronTray implements TrayPort {
  create(options: TrayCreateOptions): TrayHandle {
    const iconPath = resolveIconPath(options.iconPath);
    if (!iconPath) {
      throw new WindowError('WINDOW_TRAY_FAILED', 'Ícone da bandeja não encontrado.');
    }

    let tray: Tray;
    try {
      tray = new Tray(iconPath);
    } catch (error) {
      throw new WindowError('WINDOW_TRAY_FAILED', 'Não foi possível criar a bandeja.', {
        cause: error,
      });
    }

    tray.setToolTip(options.tooltip);
    tray.setContextMenu(
      Menu.buildFromTemplate(
        options.items.map((item) =>
          item.separator
            ? { type: 'separator' as const }
            : {
                id: item.id,
                label: item.label,
                click: item.click,
              },
        ),
      ),
    );
    tray.on('click', options.onClick);
    return {
      destroy: () => {
        tray.destroy();
      },
    };
  }
}

function resolveIconPath(iconPath: string): string | null {
  if (existsSync(iconPath)) {
    return iconPath;
  }
  if (/\.ico$/i.test(iconPath)) {
    const png = iconPath.replace(/\.ico$/i, '.png');
    if (existsSync(png)) {
      return png;
    }
  }
  return null;
}
