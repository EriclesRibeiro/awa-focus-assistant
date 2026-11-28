import { describe, expect, it, vi } from 'vitest';
import type { DisplayInfo } from '@shared/domain/window';
import { WindowManager, type WindowManagerOptions } from '@main/windows/window-manager';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import {
  display,
  FakeScreen,
  FakeShortcut,
  FakeTray,
  FakeWindowFactory,
  FakeWindowRegistry,
} from './helpers/fakes';

interface Harness {
  manager: WindowManager;
  factory: FakeWindowFactory;
  screen: FakeScreen;
  shortcut: FakeShortcut;
  tray: FakeTray;
  registry: FakeWindowRegistry;
  logger: RecordingLogger;
  clock: FakeClock;
  onQuit: ReturnType<typeof vi.fn>;
  onBarsVisibilityChanged: ReturnType<typeof vi.fn>;
}

function createHarness(
  displays: DisplayInfo[] = [display('1')],
  overrides: Partial<WindowManagerOptions> = {},
): Harness {
  const factory = new FakeWindowFactory();
  const screen = new FakeScreen(displays);
  const shortcut = new FakeShortcut();
  const tray = new FakeTray();
  const registry = new FakeWindowRegistry();
  const logger = new RecordingLogger();
  const clock = new FakeClock();
  const onQuit = vi.fn();
  const onBarsVisibilityChanged = vi.fn();

  const manager = new WindowManager({
    factory,
    screen,
    shortcut,
    tray,
    registry,
    logger,
    clock,
    layout: {
      anchor: 'top',
      signalWidth: 64,
      signalHeight: 28,
      panelWidth: 460,
      panelHeight: 584,
      minPanelHeight: 264,
      topOffset: 4,
      edgeOffset: 4,
      rightInset: 18,
    },
    defaultShortcut: 'CommandOrControl+Alt+A',
    settingsWidth: 520,
    settingsHeight: 600,
    displayDebounceMs: 0,
    startupShowTimeoutMs: 0,
    trayIconPath: 'tray.ico',
    onQuit,
    onBarsVisibilityChanged,
    ...overrides,
  });

  return {
    manager,
    factory,
    screen,
    shortcut,
    tray,
    registry,
    logger,
    clock,
    onQuit,
    onBarsVisibilityChanged,
  };
}

function markReady(harness: Harness): void {
  for (const bar of harness.factory.bars) {
    bar.emit('ready-to-show');
  }
}

describe('WindowManager', () => {
  it('creates one visible bar per display, the tray and the default shortcut', async () => {
    const harness = createHarness();

    await harness.manager.start(null);
    markReady(harness);

    expect(harness.factory.bars).toHaveLength(1);
    expect(harness.factory.bars[0]?.bounds).toEqual({
      x: 928,
      y: 4,
      width: 64,
      height: 28,
    });
    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.factory.bars[0]?.loaded).toBe(true);
    expect(harness.factory.bars[0]?.contextMenu.map((item) => item.id)).toEqual([
      'toggle',
      'settings',
      'quit',
    ]);
    expect(harness.registry.visibleBars()).toEqual([harness.factory.bars[0]?.windowId]);
    expect(harness.tray.created?.tooltip).toBe('AWA');
    expect(harness.shortcut.registered.has('CommandOrControl+Alt+A')).toBe(true);
    expect(harness.onBarsVisibilityChanged).toHaveBeenCalled();
  });

  it('creates one bar per display and sorts the primary first', async () => {
    const harness = createHarness([
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
      display('1'),
    ]);

    await harness.manager.start(null);

    expect(harness.factory.bars).toHaveLength(2);
    expect(harness.factory.bars.map((bar) => bar.displayId)).toEqual(['1', '2']);
    expect(harness.factory.bars[0]?.bounds).toEqual({
      x: 928,
      y: 4,
      width: 64,
      height: 28,
    });
    expect(harness.factory.bars[1]?.bounds).toEqual({
      x: 2848,
      y: 4,
      width: 64,
      height: 28,
    });
    expect(harness.manager.barEntries()).toHaveLength(2);
  });

  it('creates and registers a bar when a display is added', async () => {
    const harness = createHarness();
    await harness.manager.start(null);

    harness.screen.setDisplays([
      display('1'),
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
    ]);
    markReady(harness);

    expect(harness.factory.bars).toHaveLength(2);
    expect(harness.factory.bars[1]?.displayId).toBe('2');
    expect(harness.factory.bars[1]?.visible).toBe(true);
    expect(harness.registry.visibleBars()).toHaveLength(2);
    expect(harness.logger.records.some((record) => record.event === 'window.display.added')).toBe(
      true,
    );
  });

  it('destroys the bar and clears the expansion when a display is removed', async () => {
    const harness = createHarness([
      display('1'),
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
    ]);
    await harness.manager.start(null);
    harness.manager.setExpanded('2', true);

    harness.screen.setDisplays([display('1')]);

    expect(harness.factory.bars[1]?.destroyed).toBe(true);
    expect(harness.registry.entries.has(harness.factory.bars[1]!.windowId)).toBe(false);
    expect(harness.manager.barEntries()).toHaveLength(1);
    expect(harness.manager.barEntries().find((entry) => entry.displayId === '2')).toBeUndefined();
  });

  it('recomputes bounds on DPI/work-area changes', async () => {
    const harness = createHarness();
    await harness.manager.start(null);

    harness.screen.setDisplays([
      display('1', {
        scaleFactor: 1.5,
        workArea: { x: 0, y: 0, width: 2560, height: 1400 },
      }),
    ]);

    expect(harness.factory.bars[0]?.bounds).toEqual({
      x: 1248,
      y: 4,
      width: 64,
      height: 28,
    });
    expect(harness.logger.records.some((record) => record.event === 'window.display.metrics')).toBe(
      true,
    );
  });

  it('clamps the expanded height to a small work area', async () => {
    const harness = createHarness([
      display('1', {
        workArea: { x: 0, y: 0, width: 800, height: 280 },
      }),
    ]);
    await harness.manager.start(null);

    harness.manager.setExpanded('1', true);

    expect(harness.factory.bars[0]?.bounds.height).toBe(276);
  });

  it('toggles bars without recreating windows and resets the expansion', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.setExpanded('1', true);

    harness.manager.toggleBars();

    expect(harness.factory.bars[0]?.visible).toBe(false);
    expect(harness.factory.bars[0]?.bounds.height).toBe(28);
    expect(harness.registry.visibleBars()).toEqual([]);
    expect(harness.manager.barEntries()[0]?.expanded).toBe(false);

    harness.manager.toggleBars();

    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.factory.bars).toHaveLength(1);
    expect(harness.registry.visibleBars()).toHaveLength(1);
  });

  it('keeps at most one bar expanded', async () => {
    const harness = createHarness([
      display('1'),
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
    ]);
    await harness.manager.start(null);
    markReady(harness);

    harness.manager.setExpanded('1', true);
    expect(harness.factory.bars[0]?.bounds.height).toBe(584);

    harness.manager.setExpanded('2', true);

    expect(harness.factory.bars[0]?.bounds.height).toBe(28);
    expect(harness.factory.bars[1]?.bounds.height).toBe(584);
    expect(harness.manager.barEntries().filter((entry) => entry.expanded)).toHaveLength(1);
    expect(harness.manager.barEntries()[0]?.expanded).toBe(false);
    expect(harness.manager.barEntries()[1]?.expanded).toBe(true);
  });

  it('is idempotent when setting the same expansion state', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    const setBounds = vi.spyOn(harness.factory.bars[0]!, 'setBounds');

    harness.manager.setExpanded('1', false);
    harness.manager.setExpanded('1', true);
    setBounds.mockClear();
    harness.manager.setExpanded('1', true);

    expect(setBounds).not.toHaveBeenCalled();
  });

  it('throws WINDOW_NOT_FOUND for an unknown or destroyed display', async () => {
    const harness = createHarness();
    await harness.manager.start(null);

    expect(() => harness.manager.setExpanded('other', true)).toThrow(
      expect.objectContaining({ code: 'WINDOW_NOT_FOUND' }),
    );

    harness.factory.bars[0]?.destroy();
    expect(() => harness.manager.setExpanded('1', true)).toThrow(
      expect.objectContaining({ code: 'WINDOW_NOT_FOUND' }),
    );
  });

  it('registers the default shortcut but keeps running on conflict', async () => {
    const harness = createHarness();
    harness.shortcut.hold('CommandOrControl+Alt+A');

    await harness.manager.start(null);
    markReady(harness);

    expect(harness.manager.shortcutState()).toEqual({
      accelerator: null,
      status: 'conflict',
    });
    expect(harness.factory.bars[0]?.visible).toBe(true);
  });

  it('changes the shortcut with validation and rollback', async () => {
    const harness = createHarness();
    await harness.manager.start(null);

    await harness.manager.changeShortcut('Ctrl+Shift+F2');
    expect(harness.shortcut.registered.has('Ctrl+Shift+F2')).toBe(true);

    harness.shortcut.hold('Ctrl+Alt+X');
    await expect(harness.manager.changeShortcut('Ctrl+Alt+X')).rejects.toMatchObject({
      code: 'WINDOW_SHORTCUT_CONFLICT',
    });
    expect(harness.shortcut.registered.has('Ctrl+Shift+F2')).toBe(true);

    await expect(harness.manager.changeShortcut('Alt+F4')).rejects.toMatchObject({
      code: 'WINDOW_SHORTCUT_INVALID',
    });
  });

  it('opens a single Settings window, focuses it and unregisters on close', async () => {
    const harness = createHarness();
    await harness.manager.start(null);

    harness.manager.openSettings();
    harness.manager.openSettings();

    expect(harness.factory.settings).toHaveLength(1);
    expect(harness.factory.settings[0]?.focused).toBe(true);
    expect(harness.factory.settings[0]?.bounds).toEqual({
      x: 700,
      y: 40,
      width: 520,
      height: 600,
    });
    expect(harness.registry.entries.get(harness.factory.settings[0]!.windowId)?.role).toBe(
      'settings',
    );

    harness.factory.settings[0]?.emit('closed');
    expect(harness.registry.entries.has(harness.factory.settings[0]!.windowId)).toBe(false);

    harness.manager.openSettings();
    expect(harness.factory.settings).toHaveLength(2);
  });

  it('collapses the expanded bar before opening Settings', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    harness.manager.setExpanded('1', true);
    expect(harness.factory.bars[0]?.bounds.height).toBe(584);

    harness.manager.openSettings('1');

    expect(harness.manager.barEntries()[0]?.expanded).toBe(false);
    expect(harness.factory.bars[0]?.bounds.height).toBe(28);
    expect(harness.factory.settings[0]?.focused).toBe(true);
  });

  it('positions Settings on the display that opened it', async () => {
    const second = display('2', {
      primary: false,
      workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
    });
    const harness = createHarness([display('1'), second]);
    await harness.manager.start(null);

    harness.manager.openSettings('2');

    expect(harness.factory.settings[0]?.bounds).toEqual({
      x: 2620,
      y: 40,
      width: 520,
      height: 600,
    });
  });

  it('shows the bars and focuses Settings on a second instance', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.toggleBars();

    harness.manager.onSecondInstance();

    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.logger.records.some((record) => record.event === 'window.second_instance')).toBe(
      true,
    );

    harness.manager.openSettings();
    const settings = harness.factory.settings[0]!;
    settings.focused = false;
    harness.manager.onSecondInstance();
    expect(settings.focused).toBe(true);
  });

  it('reloads once and recreates the bar after a second renderer crash', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    const first = harness.factory.bars[0]!;

    first.emit('render-process-gone', { reason: 'crashed' });
    expect(first.reloadCount).toBe(1);
    expect(harness.factory.bars).toHaveLength(1);

    first.emit('render-process-gone', { reason: 'crashed' });
    expect(harness.factory.bars).toHaveLength(2);
    markReady(harness);
    expect(harness.factory.bars[1]?.displayId).toBe('1');
    expect(harness.factory.bars[1]?.visible).toBe(true);
    expect(harness.registry.entries.has(first.windowId)).toBe(false);
  });

  it('keeps the remaining bars when one bar fails to create', async () => {
    const harness = createHarness([
      display('1'),
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
    ]);
    harness.factory.failNextBar = true;

    await harness.manager.start(null);

    expect(harness.factory.bars).toHaveLength(1);
    expect(harness.factory.bars[0]?.displayId).toBe('2');
    expect(harness.tray.created).not.toBeNull();
  });

  it('keeps the bar context menu when the tray fails', async () => {
    const harness = createHarness();
    harness.tray.fail = true;

    await harness.manager.start(null);

    expect(harness.factory.bars[0]?.contextMenu.map((item) => item.id)).toEqual([
      'toggle',
      'settings',
      'quit',
    ]);
    expect(
      harness.logger.records.some(
        (record) =>
          record.event === 'window.tray.failed' && record.fields?.['code'] === 'WINDOW_TRAY_FAILED',
      ),
    ).toBe(true);
  });

  it('wires the bar context menu actions', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    const items = harness.factory.bars[0]!.contextMenu;

    items.find((item) => item.id === 'toggle')?.click();
    expect(harness.factory.bars[0]?.visible).toBe(false);

    items.find((item) => item.id === 'settings')?.click();
    expect(harness.factory.settings).toHaveLength(1);

    items.find((item) => item.id === 'quit')?.click();
    expect(harness.onQuit).toHaveBeenCalledOnce();
  });

  it('shuts down idempotently and releases the shortcut', async () => {
    const harness = createHarness();
    await harness.manager.start(null);

    await harness.manager.shutdown();
    await harness.manager.shutdown();

    expect(harness.shortcut.registered.size).toBe(0);
    expect(harness.manager.shortcutState().status).toBe('unregistered');
    expect(harness.factory.bars[0]?.destroyed).toBe(true);
    expect(harness.registry.entries.size).toBe(0);
  });

  it('ignores work before start and after shutdown', async () => {
    const harness = createHarness();

    harness.manager.toggleBars();
    harness.manager.onSecondInstance();
    harness.manager.applyDisplays([display('2')]);
    harness.manager.openSettings();
    await expect(harness.manager.changeShortcut('Ctrl+Alt+X')).rejects.toMatchObject({
      code: 'WINDOW_NOT_FOUND',
    });

    expect(harness.factory.bars).toHaveLength(0);
    expect(harness.factory.settings).toHaveLength(0);

    await harness.manager.start(null);
    await harness.manager.shutdown();

    harness.manager.toggleBars();
    harness.manager.onSecondInstance();
    harness.manager.applyDisplays([]);
    harness.manager.openSettings();
    await harness.manager.start(null);

    expect(harness.factory.settings).toHaveLength(0);
  });

  it('debounces display reconciliation and coalesces bursts', async () => {
    const harness = createHarness([display('1')], {
      displayDebounceMs: 10,
    });
    await harness.manager.start(null);

    harness.screen.setDisplays([
      display('1'),
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
    ]);
    harness.screen.setDisplays([
      display('1'),
      display('2', {
        primary: false,
        workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      }),
      display('3', {
        primary: false,
        workArea: { x: 3840, y: 0, width: 1920, height: 1040 },
      }),
    ]);

    expect(harness.factory.bars).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(harness.factory.bars).toHaveLength(3);
  });

  it('cancels a pending display reconciliation on shutdown', async () => {
    const harness = createHarness([display('1')], {
      displayDebounceMs: 5000,
    });
    await harness.manager.start(null);

    harness.screen.setDisplays([display('1'), display('2')]);
    await harness.manager.shutdown();

    expect(harness.factory.bars).toHaveLength(1);
  });

  it('logs and skips a display whose bounds cannot be applied', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    harness.factory.bars[0]!.setBounds = () => {
      throw new Error('display gone');
    };

    harness.screen.setDisplays([
      display('1', {
        workArea: { x: 0, y: 0, width: 2560, height: 1400 },
      }),
    ]);

    expect(
      harness.logger.records.some(
        (record) =>
          record.event === 'window.display.unavailable' &&
          record.fields?.['code'] === 'WINDOW_DISPLAY_UNAVAILABLE',
      ),
    ).toBe(true);
  });

  it('recreates an expanded bar after a fatal renderer crash', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.setExpanded('1', true);
    const first = harness.factory.bars[0]!;

    first.emit('render-process-gone', { reason: 'crashed' });
    first.emit('render-process-gone', { reason: 'crashed' });
    markReady(harness);

    expect(harness.factory.bars).toHaveLength(2);
    expect(harness.factory.bars[1]?.bounds.height).toBe(584);
    expect(harness.manager.barEntries()[0]?.expanded).toBe(true);
  });

  it('drops a bar whose display disappeared before a renderer crash', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    const internals = harness.manager as unknown as {
      displays: Map<string, DisplayInfo>;
    };
    internals.displays.clear();

    harness.factory.bars[0]!.emit('render-process-gone', { reason: 'crashed' });
    harness.factory.bars[0]!.emit('render-process-gone', { reason: 'crashed' });

    expect(harness.factory.bars[0]?.destroyed).toBe(true);
  });

  it('throws WINDOW_DISPLAY_UNAVAILABLE when the display is missing', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    const internals = harness.manager as unknown as {
      displays: Map<string, DisplayInfo>;
    };
    internals.displays.clear();

    expect(() => harness.manager.setExpanded('1', true)).toThrow(
      expect.objectContaining({ code: 'WINDOW_DISPLAY_UNAVAILABLE' }),
    );
  });
});

describe('window manager - session visibility', () => {
  it('hides the bars when the session ends and nothing is expanded', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    expect(harness.factory.bars[0]?.visible).toBe(true);

    harness.manager.setSessionActive(false);

    expect(harness.factory.bars[0]?.visible).toBe(false);
  });

  it('keeps the panel visible when the session ends with it open', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.setExpanded('1', true);

    harness.manager.setSessionActive(false);

    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.factory.bars[0]?.bounds.height).toBe(584);
  });

  it('opens the panel from the shortcut without a session', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.setSessionActive(false);
    expect(harness.factory.bars[0]?.visible).toBe(false);

    harness.manager.toggleBars();
    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.factory.bars[0]?.bounds.height).toBe(584);

    harness.manager.toggleBars();
    expect(harness.factory.bars[0]?.visible).toBe(false);
  });

  it('shows the signal again when a session starts', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.setSessionActive(false);
    harness.manager.setSessionActive(true);

    expect(harness.factory.bars[0]?.visible).toBe(true);
    expect(harness.factory.bars[0]?.bounds.height).toBe(28);
  });
});

describe('window manager - anchor', () => {
  it('repositions every bar when the anchor changes', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);

    harness.manager.setAnchor('left');

    expect(harness.factory.bars[0]?.bounds).toEqual({
      x: 4,
      y: 488,
      width: 28,
      height: 64,
    });

    harness.manager.setAnchor('top');

    expect(harness.factory.bars[0]?.bounds).toEqual({
      x: 928,
      y: 4,
      width: 64,
      height: 28,
    });
  });

  it('keeps the expanded panel bounds correct after a change', async () => {
    const harness = createHarness();
    await harness.manager.start(null);
    markReady(harness);
    harness.manager.setExpanded('1', true);

    harness.manager.setAnchor('left');

    expect(harness.factory.bars[0]?.bounds).toEqual({
      x: 4,
      y: 228,
      width: 460,
      height: 584,
    });
  });
});
