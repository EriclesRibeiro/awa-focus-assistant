import { describe, expect, it, vi } from 'vitest';
import { BarWindow } from '@main/windows/bar-window';
import { SettingsWindow } from '@main/windows/settings-window';
import { TrayManager } from '@main/windows/tray-manager';
import { createBarMenuItems } from '@main/windows/app-menu';
import { DEFAULT_BAR_LAYOUT } from '@main/windows/display-layout';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import { display, FakeTray, FakeWindowFactory } from './helpers/fakes';

function createBarWindow(options: { startupShowTimeoutMs?: number } = {}) {
  const factory = new FakeWindowFactory();
  const logger = new RecordingLogger();
  const onClosed = vi.fn();
  const onFatalRendererGone = vi.fn();
  const bar = new BarWindow({
    display: display('1'),
    factory,
    layout: DEFAULT_BAR_LAYOUT,
    logger,
    startupShowTimeoutMs: options.startupShowTimeoutMs ?? 0,
    onClosed,
    onFatalRendererGone,
  });
  return { bar, factory, logger, onClosed, onFatalRendererGone };
}

describe('BarWindow', () => {
  it('creates a compact frameless bar with the default bounds', () => {
    const harness = createBarWindow();
    harness.bar.create();

    expect(harness.factory.bars).toHaveLength(1);
    expect(harness.bar.windowId).toBe(harness.factory.bars[0]?.windowId);
    expect(harness.bar.webContents?.id).toBe(harness.factory.bars[0]?.windowId);
    expect(harness.bar.getBounds()).toEqual({
      x: 730,
      y: 20,
      width: 460,
      height: 56,
    });
    expect(harness.bar.isVisible).toBe(false);
  });

  it('shows only after ready-to-show when requested before loading', () => {
    const harness = createBarWindow();
    harness.bar.create();

    harness.bar.showInactive();
    expect(harness.factory.bars[0]?.visible).toBe(false);

    harness.factory.bars[0]?.emit('ready-to-show');
    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.bar.isVisible).toBe(true);
  });

  it('falls back to showing when ready-to-show never arrives', async () => {
    const harness = createBarWindow({ startupShowTimeoutMs: 1 });
    harness.bar.create();
    harness.bar.showInactive();

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(harness.factory.bars[0]?.visible).toBe(true);
  });

  it('clears the startup timer when ready-to-show arrives first', () => {
    const harness = createBarWindow({ startupShowTimeoutMs: 5000 });
    harness.bar.create();
    harness.bar.showInactive();

    harness.factory.bars[0]?.emit('ready-to-show');
    harness.factory.bars[0]?.emit('ready-to-show');

    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.bar.getBounds().height).toBe(56);
  });

  it('expands and collapses the bounds', () => {
    const harness = createBarWindow();
    harness.bar.create();

    harness.bar.setExpanded(true, { x: 730, y: 20, width: 460, height: 584 });
    expect(harness.factory.bars[0]?.bounds.height).toBe(584);
    expect(harness.bar.isExpanded).toBe(true);

    harness.bar.hide();
    expect(harness.factory.bars[0]?.bounds.height).toBe(56);
    expect(harness.bar.isExpanded).toBe(false);
  });

  it('reloads once and then reports a fatal renderer crash', () => {
    const harness = createBarWindow();
    harness.bar.create();
    const window = harness.factory.bars[0]!;

    window.emit('render-process-gone', { reason: 'crashed' });
    expect(window.reloadCount).toBe(1);
    expect(harness.onFatalRendererGone).not.toHaveBeenCalled();

    window.emit('render-process-gone', { reason: 'oom' });
    expect(harness.onFatalRendererGone).toHaveBeenCalledWith('1');
    expect(
      harness.logger.records.some(
        (record) => record.event === 'window.renderer.gone' && record.fields?.['reason'] === 'oom',
      ),
    ).toBe(true);
  });

  it('reports an unknown crash reason and fatal when reload throws', () => {
    const harness = createBarWindow();
    harness.bar.create();
    const window = harness.factory.bars[0]!;
    window.emit('render-process-gone');
    expect(
      harness.logger.records.some(
        (record) =>
          record.event === 'window.renderer.gone' && record.fields?.['reason'] === 'unknown',
      ),
    ).toBe(true);

    window.reload = () => {
      throw new Error('reload failed');
    };
    window.emit('render-process-gone', { reason: 'crashed' });
    expect(harness.onFatalRendererGone).toHaveBeenCalledWith('1');
  });

  it('logs an unresponsive renderer', () => {
    const harness = createBarWindow();
    harness.bar.create();

    harness.factory.bars[0]?.emit('unresponsive');

    expect(harness.logger.records.some((record) => record.event === 'window.unresponsive')).toBe(
      true,
    );
  });

  it('reports the window id when destroyed', () => {
    const harness = createBarWindow();
    harness.bar.create();
    const windowId = harness.bar.windowId;

    harness.bar.destroy();
    harness.bar.destroy();

    expect(harness.onClosed).toHaveBeenCalledWith('1', windowId);
    expect(harness.onClosed).toHaveBeenCalledOnce();
    expect(harness.bar.isDestroyed).toBe(true);
  });

  it('ignores geometry and menu updates after destruction', () => {
    const harness = createBarWindow();
    harness.bar.create();
    harness.bar.destroy();

    expect(() => {
      harness.bar.setBounds({ x: 0, y: 0, width: 1, height: 1 });
      harness.bar.setExpanded(true, { x: 0, y: 0, width: 1, height: 1 });
      harness.bar.setContextMenu([]);
      harness.bar.showInactive();
      harness.bar.hide();
    }).not.toThrow();
    expect(harness.bar.getBounds().height).toBe(56);
  });

  it('reports the window id when the window closes itself', () => {
    const harness = createBarWindow();
    harness.bar.create();
    const windowId = harness.bar.windowId;

    harness.factory.bars[0]?.destroy();

    expect(harness.onClosed).toHaveBeenCalledWith('1', windowId);
    expect(harness.bar.isDestroyed).toBe(true);
  });

  it('wraps creation failures as WINDOW_CREATE_FAILED', () => {
    const harness = createBarWindow();
    harness.factory.failNextBar = true;

    expect(() => harness.bar.create()).toThrow(
      expect.objectContaining({ code: 'WINDOW_CREATE_FAILED' }),
    );
  });
});

describe('SettingsWindow', () => {
  function createSettings() {
    const factory = new FakeWindowFactory();
    const logger = new RecordingLogger();
    const onCreated = vi.fn();
    const onClosed = vi.fn();
    const settings = new SettingsWindow({
      factory,
      width: 520,
      height: 600,
      logger,
      onCreated,
      onClosed,
    });
    return { settings, factory, logger, onCreated, onClosed };
  }

  it('creates, shows and focuses a single Settings window', () => {
    const harness = createSettings();

    harness.settings.openOrFocus();
    harness.settings.openOrFocus();

    expect(harness.factory.settings).toHaveLength(1);
    expect(harness.factory.settings[0]?.loaded).toBe(true);
    expect(harness.factory.settings[0]?.visible).toBe(true);
    expect(harness.factory.settings[0]?.focused).toBe(true);
    expect(harness.onCreated).toHaveBeenCalledOnce();
    expect(harness.settings.isOpen).toBe(true);
  });

  it('shows a minimized window before focusing', () => {
    const harness = createSettings();
    harness.settings.openOrFocus();
    const window = harness.factory.settings[0]!;
    window.minimized = true;
    window.visible = false;
    const show = vi.spyOn(window, 'show');

    harness.settings.openOrFocus();

    expect(show).toHaveBeenCalled();
    expect(window.visible).toBe(true);
  });

  it('handles external close and allows reopening', () => {
    const harness = createSettings();
    harness.settings.openOrFocus();
    const first = harness.factory.settings[0]!;

    first.emit('closed');

    expect(harness.onClosed).toHaveBeenCalledWith(first.windowId);
    expect(harness.settings.isOpen).toBe(false);

    harness.settings.openOrFocus();
    expect(harness.factory.settings).toHaveLength(2);
  });

  it('destroys only once', () => {
    const harness = createSettings();
    harness.settings.openOrFocus();

    harness.settings.destroy();
    harness.settings.destroy();

    expect(harness.onClosed).toHaveBeenCalledOnce();
    expect(harness.factory.settings[0]?.destroyed).toBe(true);
  });

  it('wraps creation failures as WINDOW_SETTINGS_FAILED', () => {
    const harness = createSettings();
    vi.spyOn(harness.factory, 'createSettings').mockImplementation(() => {
      throw new Error('boom');
    });

    expect(() => harness.settings.openOrFocus()).toThrow(
      expect.objectContaining({ code: 'WINDOW_SETTINGS_FAILED' }),
    );
  });
});

describe('TrayManager', () => {
  it('creates the tray with menu actions', () => {
    const port = new FakeTray();
    const onToggleBars = vi.fn();
    const onOpenSettings = vi.fn();
    const onQuit = vi.fn();
    const logger = new RecordingLogger();
    const manager = new TrayManager({
      port,
      iconPath: 'tray.ico',
      logger,
      onToggleBars,
      onOpenSettings,
      onQuit,
    });

    manager.create();

    expect(port.created?.items.map((item) => item.id)).toEqual(['toggle', 'settings', 'quit']);
    expect(logger.records.some((record) => record.event === 'window.tray.created')).toBe(true);

    port.clickItem('toggle');
    expect(onToggleBars).toHaveBeenCalledOnce();
    port.clickItem('settings');
    expect(onOpenSettings).toHaveBeenCalledOnce();
    port.clickItem('quit');
    expect(onQuit).toHaveBeenCalledOnce();
  });

  it('logs a tray failure without throwing', () => {
    const port = new FakeTray();
    port.fail = true;
    const logger = new RecordingLogger();
    const manager = new TrayManager({
      port,
      iconPath: 'tray.ico',
      logger,
      onToggleBars: vi.fn(),
      onOpenSettings: vi.fn(),
      onQuit: vi.fn(),
    });

    expect(() => manager.create()).not.toThrow();
    expect(
      logger.records.some(
        (record) =>
          record.event === 'window.tray.failed' && record.fields?.['code'] === 'WINDOW_TRAY_FAILED',
      ),
    ).toBe(true);
  });

  it('handles a non-Error tray failure', () => {
    class NotAnError {
      readonly message = 'boom';
    }
    const port = {
      create: () => {
        const notAnError = new NotAnError() as unknown as Error;
        throw notAnError;
      },
    };
    const logger = new RecordingLogger();
    const manager = new TrayManager({
      port,
      iconPath: 'tray.ico',
      logger,
      onToggleBars: vi.fn(),
      onOpenSettings: vi.fn(),
      onQuit: vi.fn(),
    });

    manager.create();

    expect(
      logger.records.some(
        (record) =>
          record.event === 'window.tray.failed' && record.fields?.['errorName'] === 'Unknown',
      ),
    ).toBe(true);
  });

  it('destroys the handle idempotently', () => {
    const port = new FakeTray();
    const manager = new TrayManager({
      port,
      iconPath: 'tray.ico',
      logger: new RecordingLogger(),
      onToggleBars: vi.fn(),
      onOpenSettings: vi.fn(),
      onQuit: vi.fn(),
    });

    manager.create();
    manager.destroy();
    manager.destroy();

    expect(port.created).not.toBeNull();
  });
});

describe('bar menu', () => {
  it('builds the three pt-BR actions', () => {
    const toggleBars = vi.fn();
    const openSettings = vi.fn();
    const quit = vi.fn();

    const items = createBarMenuItems({ toggleBars, openSettings, quit });

    expect(items.map((item) => item.label)).toEqual([
      'Mostrar/ocultar barras',
      'Configurações',
      'Sair',
    ]);
    items[0]?.click();
    items[1]?.click();
    items[2]?.click();
    expect(toggleBars).toHaveBeenCalledOnce();
    expect(openSettings).toHaveBeenCalledOnce();
    expect(quit).toHaveBeenCalledOnce();
  });
});
