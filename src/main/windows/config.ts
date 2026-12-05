import type { BarAnchor, BarLayoutConfig } from './display-layout';
import { DEFAULT_SHORTCUT } from './shortcut-manager';

export interface WindowConfigPaths {
  preloadPath: string;
  rendererDir: string;
  devRendererUrl: string | null;
  trayIconPath: string;
  appIconPath: string;
  partition: string;
}

export interface WindowConfig {
  layout: BarLayoutConfig;
  alwaysOnTopLevel: string;
  defaultShortcut: string;
  settingsWidth: number;
  settingsHeight: number;
  displayDebounceMs: number;
  startupShowTimeoutMs: number;
  shutdownTimeoutMs: number;
  trayIconPath: string;
  appIconPath: string;
  preloadPath: string;
  rendererDir: string;
  devRendererUrl: string | null;
  partition: string;
}

export function resolveWindowConfig(
  env: NodeJS.ProcessEnv,
  paths: WindowConfigPaths,
): WindowConfig {
  return {
    layout: {
      anchor: readAnchor(env),
      signalWidth: readInt(env, 'AWA_BAR_WIDTH_DIP', 64, 24),
      signalHeight: readInt(env, 'AWA_BAR_HEIGHT_DIP', 28, 16),
      panelWidth: readInt(env, 'AWA_BAR_PANEL_WIDTH_DIP', 460, 100),
      panelHeight: readInt(env, 'AWA_BAR_EXPANDED_HEIGHT_DIP', 584, 100),
      minPanelHeight: readInt(env, 'AWA_BAR_MIN_EXPANDED_HEIGHT_DIP', 264, 56),
      topOffset: readInt(env, 'AWA_BAR_TOP_OFFSET_DIP', 4, 0),
      edgeOffset: readInt(env, 'AWA_BAR_EDGE_OFFSET_DIP', 4, 0),
      rightInset: readInt(env, 'AWA_BAR_RIGHT_INSET_DIP', 18, 0),
    },
    alwaysOnTopLevel: readString(env, 'AWA_BAR_ALWAYS_ON_TOP_LEVEL', 'screen-saver'),
    defaultShortcut: readString(env, 'AWA_DEFAULT_SHORTCUT', DEFAULT_SHORTCUT),
    settingsWidth: readInt(env, 'AWA_SETTINGS_WIDTH', 520, 100),
    settingsHeight: readInt(env, 'AWA_SETTINGS_HEIGHT', 600, 100),
    displayDebounceMs: readInt(env, 'AWA_DISPLAY_DEBOUNCE_MS', 250, 0),
    startupShowTimeoutMs: readInt(env, 'AWA_STARTUP_SHOW_TIMEOUT_MS', 3000, 0),
    shutdownTimeoutMs: readInt(env, 'AWA_SHUTDOWN_TIMEOUT_MS', 2000, 100),
    trayIconPath: readString(env, 'AWA_TRAY_ICON', paths.trayIconPath),
    appIconPath: readString(env, 'AWA_APP_ICON', paths.appIconPath),
    preloadPath: paths.preloadPath,
    rendererDir: paths.rendererDir,
    devRendererUrl: paths.devRendererUrl,
    partition: readString(env, 'AWA_UI_PARTITION', paths.partition),
  };
}

function readString(env: NodeJS.ProcessEnv, key: string, fallback: string): string {
  const value = env[key]?.trim();
  return value ? value : fallback;
}

function readInt(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number): number {
  const raw = env[key]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= min ? parsed : fallback;
}

function readAnchor(env: NodeJS.ProcessEnv): BarAnchor {
  const raw = env['AWA_BAR_ANCHOR']?.trim().toLowerCase();
  return raw === 'left' || raw === 'right' ? raw : 'top';
}
