import type { Logger } from '@shared/contracts/logging';
import type { FocusSnapshot, FocusTick, FocusWarning } from '@shared/domain/focus';
import type { WindowRegistry } from './window-registry';
import type { SnapshotComposer } from './snapshot-composer';

export interface EventPublisherOptions {
  registry: WindowRegistry;
  composer: SnapshotComposer;
  logger: Logger;
  debounceMs: number;
}

export class EventPublisher {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(private readonly options: EventPublisherOptions) {}

  publishSnapshot(snapshot: FocusSnapshot): void {
    this.publishBars('focus:snapshot', snapshot);
  }

  publishTick(tick: FocusTick): void {
    if (this.closed) {
      return;
    }
    for (const entry of this.options.registry.visibleBars()) {
      this.send(entry, 'focus:tick', tick);
    }
  }

  publishWarning(warning: FocusWarning): void {
    this.publishBars('focus:warning', warning);
  }

  publishState(): void {
    if (this.closed || this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flushState();
    }, this.options.debounceMs);
    this.timer.unref?.();
  }

  flushState(): void {
    if (this.closed) {
      return;
    }
    const barState = this.options.composer.composeBar();
    const bars = this.options.registry.bars();
    for (const entry of bars) {
      this.send(entry, 'bar:state', barState);
    }
    this.options.logger.debug('ipc.state.published', {
      channel: 'bar:state',
      recipients: bars.length,
      revision: barState.revision,
    });

    const settingsEntry = this.options.registry.settings();
    if (settingsEntry) {
      const settingsState = this.options.composer.composeSettings();
      this.send(settingsEntry, 'settings:state', settingsState);
      this.options.logger.debug('ipc.state.published', {
        channel: 'settings:state',
        recipients: 1,
        revision: settingsState.revision,
      });
    }
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.flushState();
  }

  shutdown(): void {
    this.closed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private publishBars(channel: string, payload: unknown): void {
    if (this.closed) {
      return;
    }
    for (const entry of this.options.registry.bars()) {
      this.send(entry, channel, payload);
    }
  }

  private send(
    entry: ReturnType<WindowRegistry['bars']>[number],
    channel: string,
    payload: unknown,
  ): void {
    if (entry.sender.isDestroyed()) {
      this.options.registry.unregister(entry.webContentsId);
      this.options.logger.debug('ipc.window.destroyed', { role: entry.role });
      return;
    }
    try {
      entry.sender.send(channel, payload);
    } catch {
      this.options.logger.debug('ipc.window.destroyed', { role: entry.role });
    }
  }
}
