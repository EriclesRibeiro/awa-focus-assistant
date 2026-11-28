export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Estado geométrico da janela da barra. "Oculta" é visibilidade, não geometria. */
export type BarMode = 'signal' | 'panel';

/** Borda da tela onde a barra encosta. */
export type BarAnchor = 'top' | 'left' | 'right';

export interface DisplayInfo {
  id: string;
  workArea: WindowBounds;
  scaleFactor: number;
  primary: boolean;
}

export interface BarEntry {
  displayId: string;
  windowId: number;
  expanded: boolean;
  visible: boolean;
}

export type ShortcutStatus = 'registered' | 'conflict' | 'unregistered';

export interface ShortcutState {
  accelerator: string | null;
  status: ShortcutStatus;
}

export type WindowErrorCode =
  | 'WINDOW_CREATE_FAILED'
  | 'WINDOW_SETTINGS_FAILED'
  | 'WINDOW_SHORTCUT_INVALID'
  | 'WINDOW_SHORTCUT_CONFLICT'
  | 'WINDOW_TRAY_FAILED'
  | 'WINDOW_DISPLAY_UNAVAILABLE'
  | 'WINDOW_SECOND_INSTANCE'
  | 'WINDOW_SHUTDOWN_TIMEOUT'
  | 'WINDOW_RENDERER_GONE'
  | 'WINDOW_UNRESPONSIVE'
  | 'WINDOW_OPEN_EXTERNAL_BLOCKED'
  | 'WINDOW_NOT_FOUND';
