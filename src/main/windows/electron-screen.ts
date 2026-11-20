import { screen } from 'electron';
import type { DisplayInfo } from '@shared/domain/window';
import type { ScreenPort } from './ports';

export class ElectronScreen implements ScreenPort {
  getAllDisplays(): DisplayInfo[] {
    return screen.getAllDisplays().map((display) => toDisplayInfo(display));
  }

  getPrimaryDisplay(): DisplayInfo {
    return toDisplayInfo(screen.getPrimaryDisplay());
  }

  onChange(listener: () => void): () => void {
    const handler = (): void => listener();
    screen.on('display-added', handler);
    screen.on('display-removed', handler);
    screen.on('display-metrics-changed', handler);
    return () => {
      screen.removeListener('display-added', handler);
      screen.removeListener('display-removed', handler);
      screen.removeListener('display-metrics-changed', handler);
    };
  }
}

function toDisplayInfo(display: Electron.Display): DisplayInfo {
  return {
    id: String(display.id),
    workArea: {
      x: display.workArea.x,
      y: display.workArea.y,
      width: display.workArea.width,
      height: display.workArea.height,
    },
    scaleFactor: display.scaleFactor,
    primary: display.id === screen.getPrimaryDisplay().id,
  };
}
