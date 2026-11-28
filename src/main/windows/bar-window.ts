import type { Logger } from '@shared/contracts/logging';
import type { DisplayInfo, WindowBounds } from '@shared/domain/window';
import type { WebContentsPort } from '../ipc/transport';
import type { BarLayoutConfig } from './display-layout';
import { computeBarBounds } from './display-layout';
import { WindowError } from './errors';
import type { MenuEntry, WindowFactory, WindowHandle } from './ports';

export interface BarWindowOptions {
  display: DisplayInfo;
  factory: WindowFactory;
  layout: BarLayoutConfig;
  logger: Logger;
  startupShowTimeoutMs: number;
  onClosed: (displayId: string, windowId: number) => void;
  onFatalRendererGone: (displayId: string) => void;
}

export class BarWindow {
  private displayInfo: DisplayInfo;
  private handle: WindowHandle | null = null;
  private wantVisible = false;
  private visible = false;
  private expanded = false;
  private ready = false;
  private destroyed = false;
  private crashCount = 0;
  private readyTimer: ReturnType<typeof setTimeout> | null = null;
  private assignedWindowId = -1;

  constructor(private readonly options: BarWindowOptions) {
    this.displayInfo = options.display;
  }

  get displayId(): string {
    return this.displayInfo.id;
  }

  get windowId(): number {
    return this.handle?.windowId ?? this.assignedWindowId;
  }

  get webContents(): WebContentsPort | null {
    return this.handle?.webContents ?? null;
  }

  get isExpanded(): boolean {
    return this.expanded;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  create(): void {
    try {
      const bounds = computeBarBounds(this.displayInfo, 'signal', this.options.layout);
      this.handle = this.options.factory.createBar(this.displayInfo, bounds);
    } catch (error) {
      throw new WindowError('WINDOW_CREATE_FAILED', 'Não foi possível criar a barra.', {
        cause: error,
      });
    }

    if (!this.handle) {
      throw new WindowError('WINDOW_CREATE_FAILED', 'Barra indisponível.');
    }
    this.assignedWindowId = this.handle.windowId;

    this.handle.on('ready-to-show', () => this.markReady());
    this.handle.on('closed', () => this.handleClosed());
    this.handle.on('render-process-gone', (...args: never[]) => this.handleRendererGone(args));
    this.handle.on('unresponsive', () => {
      this.options.logger.warn('window.unresponsive', {
        displayId: this.displayId,
      });
    });

    this.handle.load();

    if (this.options.startupShowTimeoutMs > 0) {
      this.readyTimer = setTimeout(() => {
        this.readyTimer = null;
        this.markReady();
      }, this.options.startupShowTimeoutMs);
      this.readyTimer.unref?.();
    }
  }

  updateDisplay(display: DisplayInfo): void {
    this.displayInfo = display;
  }

  showInactive(): void {
    if (this.destroyed) {
      return;
    }
    this.wantVisible = true;
    if (this.ready) {
      this.handle?.showInactive();
      this.visible = true;
    }
  }

  hide(): void {
    this.wantVisible = false;
    this.visible = false;
    if (this.expanded) {
      this.handle?.setBounds(computeBarBounds(this.displayInfo, 'signal', this.options.layout));
      this.expanded = false;
    }
    this.handle?.hide();
  }

  setExpanded(expanded: boolean, bounds: WindowBounds): void {
    if (this.destroyed) {
      return;
    }
    this.expanded = expanded;
    this.handle?.setBounds(bounds);
  }

  setBounds(bounds: WindowBounds): void {
    this.handle?.setBounds(bounds);
  }

  setContextMenu(items: readonly MenuEntry[]): void {
    this.handle?.setContextMenu(items);
  }

  getBounds(): WindowBounds {
    return (
      this.handle?.getBounds() ??
      computeBarBounds(
        this.displayInfo,
        this.expanded ? 'panel' : 'signal',
        this.options.layout,
      )
    );
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    const windowId = this.windowId;
    this.destroyed = true;
    this.visible = false;
    this.wantVisible = false;
    this.clearReadyTimer();
    this.handle?.destroy();
    this.handle = null;
    this.options.onClosed(this.displayId, windowId);
  }

  private markReady(): void {
    if (this.ready || this.destroyed) {
      return;
    }
    this.ready = true;
    this.clearReadyTimer();
    if (this.wantVisible) {
      this.handle?.showInactive();
      this.visible = true;
    }
  }

  private handleClosed(): void {
    if (this.destroyed) {
      return;
    }
    const windowId = this.windowId;
    this.destroyed = true;
    this.visible = false;
    this.clearReadyTimer();
    this.handle = null;
    this.options.onClosed(this.displayId, windowId);
  }

  private handleRendererGone(args: readonly unknown[]): void {
    this.crashCount += 1;
    const reason =
      typeof args[0] === 'object' && args[0] !== null && 'reason' in args[0]
        ? String((args[0] as { reason?: unknown }).reason)
        : 'unknown';
    this.options.logger.error('window.renderer.gone', {
      displayId: this.displayId,
      reason,
    });

    if (this.crashCount <= 1) {
      try {
        this.handle?.reload();
        return;
      } catch {
        // Recria abaixo.
      }
    }

    this.options.onFatalRendererGone(this.displayId);
  }

  private clearReadyTimer(): void {
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
  }
}
