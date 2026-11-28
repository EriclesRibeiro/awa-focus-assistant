import { describe, expect, it } from 'vitest';
import { resolveWindowConfig } from '@main/windows/config';

const PATHS = {
  preloadPath: 'out/preload/index.js',
  rendererDir: 'out/renderer',
  devRendererUrl: 'http://localhost:5173',
  trayIconPath: 'resources/tray.ico',
  partition: 'awa-ui',
};

describe('resolveWindowConfig', () => {
  it('uses the documented defaults', () => {
    const config = resolveWindowConfig({}, { ...PATHS, devRendererUrl: null });

    expect(config).toEqual({
      layout: {
        anchor: 'top',
        signalWidth: 460,
        signalHeight: 56,
        panelWidth: 460,
        panelHeight: 584,
        minPanelHeight: 264,
        topOffset: 20,
        edgeOffset: 4,
        rightInset: 18,
      },
      alwaysOnTopLevel: 'screen-saver',
      defaultShortcut: 'CommandOrControl+Alt+A',
      settingsWidth: 520,
      settingsHeight: 600,
      displayDebounceMs: 250,
      startupShowTimeoutMs: 3000,
      shutdownTimeoutMs: 2000,
      trayIconPath: 'resources/tray.ico',
      preloadPath: 'out/preload/index.js',
      rendererDir: 'out/renderer',
      devRendererUrl: null,
      partition: 'awa-ui',
    });
  });

  it('accepts environment overrides', () => {
    const config = resolveWindowConfig(
      {
        AWA_BAR_WIDTH_DIP: '500',
        AWA_BAR_HEIGHT_DIP: '64',
        AWA_BAR_EXPANDED_HEIGHT_DIP: '600',
        AWA_BAR_MIN_EXPANDED_HEIGHT_DIP: '300',
        AWA_BAR_TOP_OFFSET_DIP: '10',
        AWA_BAR_ALWAYS_ON_TOP_LEVEL: 'floating',
        AWA_DEFAULT_SHORTCUT: 'Ctrl+Shift+F2',
        AWA_SETTINGS_WIDTH: '640',
        AWA_SETTINGS_HEIGHT: '720',
        AWA_DISPLAY_DEBOUNCE_MS: '0',
        AWA_STARTUP_SHOW_TIMEOUT_MS: '1000',
        AWA_SHUTDOWN_TIMEOUT_MS: '1500',
        AWA_TRAY_ICON: 'custom.ico',
        AWA_UI_PARTITION: 'awa-test',
      },
      PATHS,
    );

    expect(config).toMatchObject({
      layout: {
        anchor: 'top',
        signalWidth: 500,
        signalHeight: 64,
        panelWidth: 460,
        panelHeight: 600,
        minPanelHeight: 300,
        topOffset: 10,
        edgeOffset: 4,
        rightInset: 18,
      },
      alwaysOnTopLevel: 'floating',
      defaultShortcut: 'Ctrl+Shift+F2',
      settingsWidth: 640,
      settingsHeight: 720,
      displayDebounceMs: 0,
      startupShowTimeoutMs: 1000,
      shutdownTimeoutMs: 1500,
      trayIconPath: 'custom.ico',
      devRendererUrl: 'http://localhost:5173',
      partition: 'awa-test',
    });
  });

  it('falls back on invalid or empty values', () => {
    const config = resolveWindowConfig(
      {
        AWA_BAR_WIDTH_DIP: '10',
        AWA_BAR_HEIGHT_DIP: 'abc',
        AWA_BAR_EXPANDED_HEIGHT_DIP: '-1',
        AWA_BAR_MIN_EXPANDED_HEIGHT_DIP: '0',
        AWA_BAR_TOP_OFFSET_DIP: '1.5',
        AWA_SETTINGS_WIDTH: '0',
        AWA_SETTINGS_HEIGHT: 'x',
        AWA_DISPLAY_DEBOUNCE_MS: '-5',
        AWA_STARTUP_SHOW_TIMEOUT_MS: 'x',
        AWA_SHUTDOWN_TIMEOUT_MS: '1',
        AWA_DEFAULT_SHORTCUT: '   ',
        AWA_TRAY_ICON: '  ',
        AWA_UI_PARTITION: '',
      },
      { ...PATHS, devRendererUrl: null },
    );

    expect(config).toMatchObject({
      layout: {
        anchor: 'top',
        signalWidth: 460,
        signalHeight: 56,
        panelWidth: 460,
        panelHeight: 584,
        minPanelHeight: 264,
        topOffset: 20,
        edgeOffset: 4,
        rightInset: 18,
      },
      defaultShortcut: 'CommandOrControl+Alt+A',
      settingsWidth: 520,
      settingsHeight: 600,
      displayDebounceMs: 250,
      startupShowTimeoutMs: 3000,
      shutdownTimeoutMs: 2000,
      trayIconPath: 'resources/tray.ico',
      partition: 'awa-ui',
    });
  });
});
