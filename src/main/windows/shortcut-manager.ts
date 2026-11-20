import type { Logger } from '@shared/contracts/logging';
import type { ShortcutState, ShortcutStatus } from '@shared/domain/window';
import { WindowError } from './errors';
import type { ShortcutPort } from './ports';

export const DEFAULT_SHORTCUT = 'CommandOrControl+Alt+A';

const MODIFIERS = new Set([
  'commandorcontrol',
  'control',
  'ctrl',
  'alt',
  'shift',
  'super',
  'meta',
  'command',
  'cmd',
]);

const RESERVED = new Set([
  'alt+f4',
  'commandorcontrol+alt+delete',
  'control+alt+delete',
  'super+l',
  'meta+l',
]);

export interface ShortcutManagerOptions {
  port: ShortcutPort;
  logger: Logger;
  defaultAccelerator: string;
  onTrigger: () => void;
}

export class ShortcutManager {
  private current: string | null = null;
  private status: ShortcutStatus = 'unregistered';

  constructor(private readonly options: ShortcutManagerOptions) {}

  register(accelerator?: string | null): void {
    const next = accelerator?.trim() || this.options.defaultAccelerator;
    if (!this.validate(next)) {
      this.current = null;
      this.status = 'conflict';
      this.options.logger.warn('window.shortcut.failed', {
        accelerator: next,
        code: 'WINDOW_SHORTCUT_INVALID',
      });
      return;
    }

    let registered: boolean;
    try {
      registered = this.options.port.register(next, this.options.onTrigger);
    } catch {
      registered = false;
    }

    if (registered) {
      this.current = next;
      this.status = 'registered';
      this.options.logger.info('window.shortcut.registered', {
        accelerator: next,
      });
      return;
    }

    this.current = null;
    this.status = 'conflict';
    this.options.logger.warn('window.shortcut.failed', {
      accelerator: next,
      code: 'WINDOW_SHORTCUT_CONFLICT',
    });
  }

  change(accelerator: string): Promise<void> {
    const next = accelerator.trim() || this.options.defaultAccelerator;
    if (!this.validate(next)) {
      this.options.logger.warn('window.shortcut.failed', {
        accelerator: next,
        code: 'WINDOW_SHORTCUT_INVALID',
      });
      return Promise.reject(new WindowError('WINDOW_SHORTCUT_INVALID', 'Atalho inválido.'));
    }

    if (this.current === next) {
      this.status = 'registered';
      return Promise.resolve();
    }

    const previous = this.current;
    if (previous) {
      this.options.port.unregister(previous);
    }

    let registered: boolean;
    try {
      registered = this.options.port.register(next, this.options.onTrigger);
    } catch {
      registered = false;
    }

    if (registered) {
      this.current = next;
      this.status = 'registered';
      this.options.logger.info('window.shortcut.registered', {
        accelerator: next,
      });
      return Promise.resolve();
    }

    let rolledBack = false;
    if (previous) {
      try {
        rolledBack = this.options.port.register(previous, this.options.onTrigger);
      } catch {
        rolledBack = false;
      }
    }

    if (rolledBack && previous) {
      this.current = previous;
      this.status = 'registered';
    } else {
      this.current = null;
      this.status = 'conflict';
    }

    this.options.logger.warn('window.shortcut.failed', {
      accelerator: next,
      code: 'WINDOW_SHORTCUT_CONFLICT',
    });
    return Promise.reject(
      new WindowError('WINDOW_SHORTCUT_CONFLICT', 'Não foi possível registrar o atalho.'),
    );
  }

  validate(accelerator: string): boolean {
    if (typeof accelerator !== 'string') {
      return false;
    }
    const value = accelerator.trim();
    if (value.length < 1 || value.length > 64) {
      return false;
    }

    const parts = value.split('+').map((part) => part.trim());
    if (parts.length < 2 || parts.length > 5 || parts.some((part) => part === '')) {
      return false;
    }

    const normalized = parts.map((part) => part.toLowerCase());
    if (RESERVED.has(normalized.join('+'))) {
      return false;
    }

    const modifiers = normalized.filter((part) => MODIFIERS.has(part));
    const keys = normalized.filter((part) => !MODIFIERS.has(part));

    return modifiers.length >= 1 && keys.length === 1 && (keys[0]?.length ?? 0) <= 32;
  }

  unregister(): void {
    if (this.current) {
      this.options.port.unregister(this.current);
    }
    this.current = null;
    this.status = 'unregistered';
  }

  unregisterAll(): void {
    this.options.port.unregisterAll();
    this.current = null;
    this.status = 'unregistered';
  }

  state(): ShortcutState {
    return { accelerator: this.current, status: this.status };
  }
}
