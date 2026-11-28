import type { BarEntry, DisplayInfo, ShortcutState, WindowBounds } from '@shared/domain/window';
import { BarWindow } from './bar-window';
import { createBarMenuItems } from './app-menu';
import type { BarAnchor, BarLayoutConfig } from './display-layout';
import { computeBarBounds, computeSettingsBounds, sortDisplays } from './display-layout';
import { WindowError } from './errors';
import type { WindowManagerPorts } from './ports';
import { SettingsWindow } from './settings-window';
import { ShortcutManager } from './shortcut-manager';
import { TrayManager } from './tray-manager';

export interface WindowManagerOptions extends WindowManagerPorts {
  layout: BarLayoutConfig;
  defaultShortcut: string;
  settingsWidth: number;
  settingsHeight: number;
  displayDebounceMs: number;
  startupShowTimeoutMs: number;
  trayIconPath: string;
  onQuit: () => void;
  onBarsVisibilityChanged: () => void;
}

export class WindowManager {
  private readonly bars = new Map<string, BarWindow>();
  private readonly displays = new Map<string, DisplayInfo>();
  private layout: BarLayoutConfig;
  private settings: SettingsWindow | null = null;
  private readonly shortcutManager: ShortcutManager;
  private readonly trayManager: TrayManager;
  private expandedDisplayId: string | null = null;
  private barsVisible = false;
  /** Otimista até o primeiro snapshot; o bootstrap corrige antes de mostrar a janela. */
  private sessionActive = true;
  private started = false;
  private quitting = false;
  private displayTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeScreen: (() => void) | null = null;

  constructor(private readonly options: WindowManagerOptions) {
    this.layout = options.layout;
    this.shortcutManager = new ShortcutManager({
      port: options.shortcut,
      logger: options.logger,
      defaultAccelerator: options.defaultShortcut,
      onTrigger: () => this.toggleBars(),
    });
    this.trayManager = new TrayManager({
      port: options.tray,
      iconPath: options.trayIconPath,
      logger: options.logger,
      onToggleBars: () => this.toggleBars(),
      onOpenSettings: () => this.openSettings(),
      onQuit: options.onQuit,
    });
  }

  start(configuredShortcut: string | null): Promise<void> {
    if (this.started || this.quitting) {
      return Promise.resolve();
    }
    this.started = true;
    const startedAt = this.options.clock.nowMonoMs();

    const displays = sortDisplays(this.options.screen.getAllDisplays());
    for (const display of displays) {
      this.displays.set(display.id, display);
    }

    for (const display of displays) {
      try {
        this.createBar(display, false);
      } catch {
        // Uma barra com falha não impede as demais.
      }
    }

    this.trayManager.create();
    this.shortcutManager.register(configuredShortcut);
    this.showAll();
    this.subscribeDisplays();

    this.options.logger.info('window.bars.created', {
      count: this.bars.size,
      displays: displays.map((display) => display.id).join(','),
    });
    this.options.logger.info('window.startup.milestone', {
      stage: 'bars-visible',
      elapsedMs: this.options.clock.nowMonoMs() - startedAt,
    });
    return Promise.resolve();
  }

  toggleBars(): void {
    if (!this.started || this.quitting) {
      return;
    }
    const startedAt = this.options.clock.nowMonoMs();
    if (!this.sessionActive) {
      this.togglePanelWithoutSession();
      this.options.logger.info('window.bars.toggled', {
        visible: this.barsVisible,
        count: this.bars.size,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
      });
      return;
    }
    if (this.barsVisible) {
      this.hideAll();
    } else {
      this.showAll();
    }
    this.options.logger.info('window.bars.toggled', {
      visible: this.barsVisible,
      count: this.bars.size,
      durationMs: this.options.clock.nowMonoMs() - startedAt,
    });
  }

  setAnchor(anchor: BarAnchor): void {
    if (this.layout.anchor === anchor) {
      return;
    }
    this.layout = { ...this.layout, anchor };
    for (const bar of this.bars.values()) {
      if (bar.isDestroyed) {
        continue;
      }
      const display = this.displays.get(bar.displayId);
      if (!display) {
        continue;
      }
      try {
        bar.setBounds(computeBarBounds(display, bar.isExpanded ? 'panel' : 'signal', this.layout));
      } catch {
        this.options.logger.warn('window.display.unavailable', {
          displayId: bar.displayId,
          code: 'WINDOW_DISPLAY_UNAVAILABLE',
        });
      }
    }
    this.options.logger.info('window.bars.anchor', { anchor });
    this.options.onBarsVisibilityChanged();
  }

  setSessionActive(active: boolean): void {
    if (this.sessionActive === active) {
      return;
    }
    this.sessionActive = active;
    this.reconcileVisibility();
  }

  setExpanded(displayId: string, expanded: boolean): void {
    const bar = this.bars.get(displayId);
    if (!bar || bar.isDestroyed) {
      throw new WindowError('WINDOW_NOT_FOUND', 'Barra não encontrada.');
    }
    if (bar.isExpanded === expanded) {
      return;
    }

    if (!expanded) {
      this.collapseBar(bar);
      this.reconcileVisibility();
      return;
    }

    if (this.expandedDisplayId && this.expandedDisplayId !== displayId) {
      const previous = this.bars.get(this.expandedDisplayId);
      if (previous) {
        this.collapseBar(previous);
      }
    }

    const display = this.displayOf(displayId);
    const bounds = computeBarBounds(display, 'panel', this.layout);
    try {
      bar.setExpanded(true, bounds);
    } catch {
      this.options.logger.warn('window.display.unavailable', {
        displayId,
        code: 'WINDOW_DISPLAY_UNAVAILABLE',
      });
      return;
    }
    this.expandedDisplayId = displayId;
    this.reconcileVisibility();
    this.options.logger.debug('window.bar.expanded', {
      displayId,
      height: bounds.height,
    });
  }

  async changeShortcut(accelerator: string | null): Promise<void> {
    if (!this.started) {
      throw new WindowError('WINDOW_NOT_FOUND', 'Gerenciador de janelas não iniciado.');
    }
    await this.shortcutManager.change(accelerator ?? this.options.defaultShortcut);
  }

  openSettings(displayId?: string | null): void {
    if (!this.started || this.quitting) {
      return;
    }
    const expandedId = this.expandedDisplayId;
    if (expandedId) {
      const expanded = this.bars.get(expandedId);
      if (expanded && !expanded.isDestroyed) {
        this.setExpanded(expandedId, false);
      }
    }
    const settings = this.ensureSettings();
    const display = this.resolveDisplay(displayId);
    const bounds = display
      ? computeSettingsBounds(
          display,
          this.options.settingsWidth,
          this.options.settingsHeight,
          this.layout,
        )
      : undefined;
    settings.openOrFocus(bounds);
  }

  onSecondInstance(): void {
    this.options.logger.info('window.second_instance');
    if (!this.started) {
      return;
    }
    if (!this.barsVisible) {
      this.showAll();
    }
    if (this.settings?.isOpen) {
      this.settings.openOrFocus();
    }
  }

  applyDisplays(next: readonly DisplayInfo[]): void {
    if (!this.started || this.quitting) {
      return;
    }
    const displays = sortDisplays(next);
    const nextById = new Map(displays.map((display) => [display.id, display]));

    for (const displayId of [...this.bars.keys()]) {
      if (!nextById.has(displayId)) {
        this.destroyBar(displayId, 'display-removed');
        this.options.logger.info('window.display.removed', { displayId });
      }
    }

    this.displays.clear();
    for (const display of displays) {
      this.displays.set(display.id, display);
      const bar = this.bars.get(display.id);
      if (!bar) {
        try {
          this.createBar(display, this.barsVisible);
        } catch {
          continue;
        }
        this.options.logger.info('window.display.added', {
          displayId: display.id,
          bounds: boundsField(display.workArea),
          scaleFactor: display.scaleFactor,
        });
        continue;
      }

      bar.updateDisplay(display);
      const bounds = computeBarBounds(display, bar.isExpanded ? 'panel' : 'signal', this.layout);
      this.safeSetBounds(bar, bounds);
      this.options.logger.debug('window.display.metrics', {
        displayId: display.id,
        bounds: boundsField(display.workArea),
        scaleFactor: display.scaleFactor,
      });
    }

    if (this.expandedDisplayId && !this.bars.has(this.expandedDisplayId)) {
      this.expandedDisplayId = null;
    }
  }

  shutdown(): Promise<void> {
    if (this.quitting) {
      return Promise.resolve();
    }
    this.quitting = true;
    this.clearDisplayTimer();
    this.unsubscribeScreen?.();
    this.unsubscribeScreen = null;
    this.shortcutManager.unregisterAll();
    this.trayManager.destroy();
    this.settings?.destroy();
    this.settings = null;
    for (const displayId of [...this.bars.keys()]) {
      this.destroyBar(displayId, 'shutdown');
    }
    this.bars.clear();
    this.displays.clear();
    this.expandedDisplayId = null;
    this.barsVisible = false;
    return Promise.resolve();
  }

  barEntries(): BarEntry[] {
    return [...this.bars.values()].map((bar) => ({
      displayId: bar.displayId,
      windowId: bar.windowId,
      expanded: bar.isExpanded,
      visible: bar.isVisible,
    }));
  }

  shortcutState(): ShortcutState {
    return this.shortcutManager.state();
  }

  private createBar(display: DisplayInfo, show: boolean): BarWindow {
    const bar = new BarWindow({
      display,
      factory: this.options.factory,
      layout: this.layout,
      logger: this.options.logger,
      startupShowTimeoutMs: this.options.startupShowTimeoutMs,
      onClosed: (displayId, windowId) => this.handleBarClosed(displayId, windowId),
      onFatalRendererGone: (displayId) => this.recreateBar(displayId),
    });

    try {
      bar.create();
    } catch (error) {
      this.options.logger.error('window.bar.failed', {
        displayId: display.id,
        code: 'WINDOW_CREATE_FAILED',
        errorName: error instanceof Error ? error.name : 'Unknown',
      });
      throw error;
    }

    this.bars.set(display.id, bar);
    const webContents = bar.webContents;
    if (webContents) {
      this.options.registry.registerWindow(webContents, 'bar', display.id);
    }
    bar.setContextMenu(
      createBarMenuItems({
        toggleBars: () => this.toggleBars(),
        openSettings: () => this.openSettings(display.id),
        quit: this.options.onQuit,
      }),
    );
    this.options.logger.debug('window.bar.created', {
      displayId: display.id,
      scaleFactor: display.scaleFactor,
      bounds: boundsField(computeBarBounds(display, 'signal', this.layout)),
    });

    if (show && this.barsVisible && this.sessionActive) {
      bar.showInactive();
      this.options.registry.setWindowVisible(bar.windowId, true);
    }
    return bar;
  }

  private destroyBar(displayId: string, reason: string): void {
    const bar = this.bars.get(displayId);
    if (!bar) {
      return;
    }
    this.bars.delete(displayId);
    if (this.expandedDisplayId === displayId) {
      this.expandedDisplayId = null;
    }
    bar.destroy();
    this.options.logger.debug('window.bar.destroyed', { displayId, reason });
  }

  private handleBarClosed(displayId: string, windowId: number): void {
    if (windowId >= 0) {
      this.options.registry.unregisterWindow(windowId);
    }
    const current = this.bars.get(displayId);
    if (current && current.windowId !== windowId) {
      return;
    }
    this.bars.delete(displayId);
    if (this.expandedDisplayId === displayId) {
      this.expandedDisplayId = null;
    }
  }

  private recreateBar(displayId: string): void {
    if (this.quitting) {
      return;
    }
    const display = this.displays.get(displayId);
    if (!display) {
      this.destroyBar(displayId, 'renderer-gone');
      return;
    }

    const wasVisible = this.bars.get(displayId)?.isVisible ?? this.barsVisible;
    const wasExpanded = this.expandedDisplayId === displayId;
    this.destroyBar(displayId, 'renderer-gone');
    this.options.logger.warn('window.renderer.recreated', { displayId });

    try {
      const bar = this.createBar(display, wasVisible);
      if (wasExpanded) {
        this.setExpanded(bar.displayId, true);
      }
    } catch {
      // Sem barra neste display até o próximo hot-plug/startup.
    }
  }

  private collapseBar(bar: BarWindow): void {
    const display = this.displays.get(bar.displayId);
    const bounds = display ? computeBarBounds(display, 'signal', this.layout) : bar.getBounds();
    bar.setExpanded(false, bounds);
    if (this.expandedDisplayId === bar.displayId) {
      this.expandedDisplayId = null;
    }
    this.options.logger.debug('window.bar.collapsed', {
      displayId: bar.displayId,
    });
  }

  private showAll(): void {
    if (this.quitting) {
      return;
    }
    this.barsVisible = true;
    this.reconcileVisibility();
  }

  /**
   * Visível quando o usuário quer a barra e existe sessão — ou quando o painel está aberto, que é o
   * caminho para escolher uma task sem sessão (D-18).
   */
  private reconcileVisibility(): void {
    if (!this.started || this.quitting) {
      return;
    }
    for (const bar of this.bars.values()) {
      if (bar.isDestroyed) {
        continue;
      }
      const shouldShow =
        this.barsVisible && (this.sessionActive || this.expandedDisplayId === bar.displayId);
      if (shouldShow) {
        if (!bar.isVisible) {
          bar.showInactive();
          this.options.registry.setWindowVisible(bar.windowId, true);
        }
      } else {
        // Chama hide mesmo quando `isVisible` ainda é falso: a janela pode estar querendo aparecer
        // (showInactive antes do ready-to-show) e precisa ter o desejo cancelado.
        bar.hide();
        this.options.registry.setWindowVisible(bar.windowId, false);
      }
    }
    this.options.onBarsVisibilityChanged();
  }

  private togglePanelWithoutSession(): void {
    if (this.expandedDisplayId) {
      this.setExpanded(this.expandedDisplayId, false);
      return;
    }
    const display = this.primaryDisplay();
    if (!display) {
      return;
    }
    this.barsVisible = true;
    try {
      this.setExpanded(display.id, true);
    } catch {
      this.options.logger.warn('window.display.unavailable', {
        displayId: display.id,
        code: 'WINDOW_DISPLAY_UNAVAILABLE',
      });
    }
  }

  private primaryDisplay(): DisplayInfo | null {
    for (const candidate of this.displays.values()) {
      if (candidate.primary) {
        return candidate;
      }
    }
    const first = this.displays.values().next();
    return first.done ? null : first.value;
  }

  private hideAll(): void {
    this.expandedDisplayId = null;
    for (const bar of this.bars.values()) {
      bar.hide();
      this.options.registry.setWindowVisible(bar.windowId, false);
    }
    this.barsVisible = false;
    this.options.onBarsVisibilityChanged();
  }

  private resolveDisplay(displayId?: string | null): DisplayInfo | null {
    if (displayId) {
      const display = this.displays.get(displayId);
      if (display) {
        return display;
      }
    }
    return this.displays.values().next().value ?? null;
  }

  private displayOf(displayId: string): DisplayInfo {
    const display = this.displays.get(displayId);
    if (!display) {
      throw new WindowError('WINDOW_DISPLAY_UNAVAILABLE', 'Display indisponível.');
    }
    return display;
  }

  private safeSetBounds(bar: BarWindow, bounds: WindowBounds): void {
    try {
      bar.setBounds(bounds);
    } catch {
      this.options.logger.warn('window.display.unavailable', {
        displayId: bar.displayId,
        code: 'WINDOW_DISPLAY_UNAVAILABLE',
      });
    }
  }

  private ensureSettings(): SettingsWindow {
    if (this.settings) {
      return this.settings;
    }
    this.settings = new SettingsWindow({
      factory: this.options.factory,
      width: this.options.settingsWidth,
      height: this.options.settingsHeight,
      logger: this.options.logger,
      onCreated: (handle) => {
        this.options.registry.registerWindow(handle.webContents, 'settings', null);
      },
      onClosed: (windowId) => {
        this.options.registry.unregisterWindow(windowId);
        this.settings = null;
        this.options.logger.debug('window.settings.closed', { windowId });
      },
    });
    return this.settings;
  }

  private subscribeDisplays(): void {
    this.unsubscribeScreen = this.options.screen.onChange(() => {
      this.scheduleDisplayReconcile();
    });
  }

  private scheduleDisplayReconcile(): void {
    if (this.options.displayDebounceMs <= 0) {
      this.applyDisplays(this.options.screen.getAllDisplays());
      return;
    }
    if (this.displayTimer) {
      clearTimeout(this.displayTimer);
    }
    this.displayTimer = setTimeout(() => {
      this.displayTimer = null;
      this.applyDisplays(this.options.screen.getAllDisplays());
    }, this.options.displayDebounceMs);
    this.displayTimer.unref?.();
  }

  private clearDisplayTimer(): void {
    if (this.displayTimer) {
      clearTimeout(this.displayTimer);
      this.displayTimer = null;
    }
  }
}

function boundsField(bounds: WindowBounds): string {
  return `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
}
