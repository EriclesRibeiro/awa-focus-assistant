import { describe, expect, it, vi } from 'vitest';
import { ShortcutManager } from '@main/windows/shortcut-manager';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import { FakeShortcut } from './helpers/fakes';

function createManager(port = new FakeShortcut()) {
  const onTrigger = vi.fn();
  const logger = new RecordingLogger();
  const manager = new ShortcutManager({
    port,
    logger,
    defaultAccelerator: 'CommandOrControl+Alt+A',
    onTrigger,
  });
  return { manager, port, logger, onTrigger };
}

describe('ShortcutManager', () => {
  it('registers the default accelerator and exposes its state', () => {
    const { manager, port, onTrigger } = createManager();

    manager.register(null);

    expect(port.registered.has('CommandOrControl+Alt+A')).toBe(true);
    expect(manager.state()).toEqual({
      accelerator: 'CommandOrControl+Alt+A',
      status: 'registered',
    });

    port.trigger('CommandOrControl+Alt+A');
    expect(onTrigger).toHaveBeenCalledOnce();
  });

  it('accepts valid accelerators and rejects invalid/reserved ones', () => {
    const { manager } = createManager();

    for (const value of ['CommandOrControl+Alt+A', 'Ctrl+Shift+F2', 'Alt+Space', 'Super+K']) {
      expect(manager.validate(value)).toBe(true);
    }

    for (const value of [
      '',
      'A',
      'Ctrl+',
      '+Alt+A',
      'Ctrl+Alt',
      'Ctrl+Alt+A+B',
      'Alt+F4',
      'CommandOrControl+Alt+Delete',
      'Super+L',
      'Ctrl+Alt+'.padEnd(70, 'X'),
    ]) {
      expect(manager.validate(value)).toBe(false);
    }
  });

  it('keeps the app running when the default is already taken', () => {
    const port = new FakeShortcut();
    port.hold('CommandOrControl+Alt+A');
    const { manager, logger } = createManager(port);

    manager.register(null);

    expect(manager.state()).toEqual({
      accelerator: null,
      status: 'conflict',
    });
    expect(
      logger.records.some(
        (record) =>
          record.event === 'window.shortcut.failed' &&
          record.fields?.['code'] === 'WINDOW_SHORTCUT_CONFLICT',
      ),
    ).toBe(true);
  });

  it('marks invalid accelerators as conflict at startup', () => {
    const { manager } = createManager();

    manager.register('not a valid shortcut');

    expect(manager.state()).toEqual({
      accelerator: null,
      status: 'conflict',
    });
  });

  it('changes to a valid accelerator and unregisters the previous one', async () => {
    const { manager, port } = createManager();
    manager.register(null);

    await manager.change('Ctrl+Shift+F2');

    expect(port.registered.has('CommandOrControl+Alt+A')).toBe(false);
    expect(port.registered.has('Ctrl+Shift+F2')).toBe(true);
    expect(manager.state().accelerator).toBe('Ctrl+Shift+F2');
  });

  it('is a no-op when changing to the current accelerator', async () => {
    const { manager, port } = createManager();
    manager.register(null);
    const attempts = port.attempts.length;

    await manager.change('CommandOrControl+Alt+A');

    expect(port.attempts).toHaveLength(attempts);
    expect(manager.state().status).toBe('registered');
  });

  it('rolls back to the previous accelerator when the new one is taken', async () => {
    const port = new FakeShortcut();
    const { manager } = createManager(port);
    manager.register(null);
    port.hold('Ctrl+Shift+F2');

    await expect(manager.change('Ctrl+Shift+F2')).rejects.toMatchObject({
      code: 'WINDOW_SHORTCUT_CONFLICT',
    });

    expect(port.registered.has('CommandOrControl+Alt+A')).toBe(true);
    expect(manager.state()).toEqual({
      accelerator: 'CommandOrControl+Alt+A',
      status: 'registered',
    });
  });

  it('enters conflict when both the new and the rollback registration fail', async () => {
    const port = new FakeShortcut();
    const { manager } = createManager(port);
    manager.register(null);
    port.hold('Ctrl+Shift+F2');

    const originalRegister = port.register.bind(port);
    port.register = (accelerator, callback) => {
      if (accelerator === 'CommandOrControl+Alt+A') {
        return false;
      }
      return originalRegister(accelerator, callback);
    };

    await expect(manager.change('Ctrl+Shift+F2')).rejects.toMatchObject({
      code: 'WINDOW_SHORTCUT_CONFLICT',
    });
    expect(manager.state()).toEqual({
      accelerator: null,
      status: 'conflict',
    });
  });

  it('rejects an invalid change without touching the current registration', async () => {
    const { manager, port } = createManager();
    manager.register(null);

    await expect(manager.change('Alt+F4')).rejects.toMatchObject({
      code: 'WINDOW_SHORTCUT_INVALID',
    });
    expect(port.registered.has('CommandOrControl+Alt+A')).toBe(true);
  });

  it('treats a thrown registration as a conflict', () => {
    const port = new FakeShortcut();
    port.throwOnRegister = true;
    const { manager } = createManager(port);

    manager.register(null);

    expect(manager.state().status).toBe('conflict');
  });

  it('unregisters one or all accelerators', () => {
    const { manager, port } = createManager();
    manager.register(null);
    manager.unregister();
    expect(port.registered.size).toBe(0);
    expect(manager.state().status).toBe('unregistered');

    manager.register('Ctrl+Shift+F2');
    port.hold('Ctrl+Alt+X');
    manager.unregisterAll();
    expect(port.registered.size).toBe(0);
    expect(manager.state().status).toBe('unregistered');
  });
});
