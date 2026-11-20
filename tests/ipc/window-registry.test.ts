import { describe, expect, it, vi } from 'vitest';
import type { WebContentsPort } from '@main/ipc/transport';
import { WindowRegistry } from '@main/ipc/window-registry';

function sender(id: number): WebContentsPort {
  return {
    id,
    mainFrame: { url: `file:///app/${id}.html`, routingId: id },
    isDestroyed: () => false,
    send: vi.fn(),
  };
}

describe('WindowRegistry', () => {
  it('registers roles, finds bars/settings and unregisters', () => {
    const registry = new WindowRegistry();
    const bar = sender(1);
    const settings = sender(2);

    const entry = registry.register(bar, 'bar', 'display-1');
    expect(entry).toMatchObject({
      webContentsId: 1,
      role: 'bar',
      displayId: 'display-1',
      alive: true,
    });
    expect(registry.roleOf(1)).toBe('bar');
    expect(registry.entryOf(1)).toBe(entry);
    expect(registry.bars()).toEqual([entry]);
    expect(registry.settings()).toBeNull();
    expect(registry.size()).toBe(1);

    registry.register(settings, 'settings', null);
    expect(registry.settings()).toMatchObject({
      webContentsId: 2,
      role: 'settings',
    });
    expect(registry.roleOf(2)).toBe('settings');

    expect(registry.unregister(2)).toMatchObject({ webContentsId: 2 });
    expect(registry.unregister(2)).toBeNull();
    expect(registry.settings()).toBeNull();
    expect(registry.roleOf(2)).toBeNull();
    expect(registry.size()).toBe(1);
  });

  it('marks a window destroyed without removing its role', () => {
    const registry = new WindowRegistry();
    registry.register(sender(1), 'bar', 'display-1');

    registry.markDestroyed(1);

    expect(registry.entryOf(1)?.alive).toBe(false);
    expect(registry.roleOf(1)).toBe('bar');
    expect(registry.bars()).toEqual([]);
  });

  it('tracks visibility for tick fan-out', () => {
    const registry = new WindowRegistry();
    registry.register(sender(1), 'bar', 'display-1');
    registry.register(sender(2), 'bar', 'display-2');

    expect(registry.visibleBars()).toEqual([]);

    registry.setVisible(1, true);
    registry.setVisible(2, true);
    expect(registry.visibleBars().map((entry) => entry.webContentsId)).toEqual([1, 2]);

    registry.setVisible(1, false);
    expect(registry.visibleBars().map((entry) => entry.webContentsId)).toEqual([2]);

    registry.markDestroyed(2);
    expect(registry.visibleBars()).toEqual([]);
  });

  it('replaces an entry when the same webContents registers again', () => {
    const registry = new WindowRegistry();
    const first = sender(1);
    registry.register(first, 'bar', 'display-1');
    const second = sender(1);
    registry.register(second, 'settings', null);

    expect(registry.size()).toBe(1);
    expect(registry.roleOf(1)).toBe('settings');
    expect(registry.entryOf(1)?.sender).toBe(second);
  });
});
