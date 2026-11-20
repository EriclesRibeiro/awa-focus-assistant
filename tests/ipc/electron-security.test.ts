import type { App, Session } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { applySessionSecurity, installAppSecurity } from '@main/ipc/electron-security';

describe('electron security policy', () => {
  it('denies window.open, navigation and webviews', () => {
    const appHandlers = new Map<string, (...args: never[]) => void>();
    const app = {
      on: (event: string, handler: (...args: never[]) => void) => {
        appHandlers.set(event, handler);
      },
    } as unknown as App;
    installAppSecurity(app);

    const contentsHandlers = new Map<string, (...args: never[]) => void>();
    const setWindowOpenHandler = vi.fn((handler: unknown) => {
      void handler;
      return { action: 'deny' as const };
    });
    const contents = {
      setWindowOpenHandler,
      on: (event: string, handler: (...args: never[]) => void) => {
        contentsHandlers.set(event, handler);
      },
      getURL: () => 'file:///app/out/renderer/bar.html',
    };

    appHandlers.get('web-contents-created')?.({} as never, contents as never);
    expect(setWindowOpenHandler).toHaveBeenCalledOnce();
    const openHandler = setWindowOpenHandler.mock.calls[0]?.[0] as (() => unknown) | undefined;
    expect(openHandler?.()).toEqual({ action: 'deny' });

    const navigate = contentsHandlers.get('will-navigate') as
      ((event: { preventDefault: () => void }, url: string) => void) | undefined;
    const blocked = { preventDefault: vi.fn() };
    navigate?.(blocked, 'https://evil.example');
    expect(blocked.preventDefault).toHaveBeenCalledOnce();

    const allowed = { preventDefault: vi.fn() };
    navigate?.(allowed, 'file:///app/out/renderer/bar.html');
    expect(allowed.preventDefault).not.toHaveBeenCalled();

    const attach = contentsHandlers.get('will-attach-webview') as
      ((event: { preventDefault: () => void }) => void) | undefined;
    const webview = { preventDefault: vi.fn() };
    attach?.(webview);
    expect(webview.preventDefault).toHaveBeenCalledOnce();
  });

  it('denies Chromium permissions', () => {
    let requestHandler: ((...args: never[]) => void) | undefined;
    let checkHandler: (() => boolean) | undefined;
    const session = {
      setPermissionRequestHandler: (handler: (...args: never[]) => void) => {
        requestHandler = handler;
      },
      setPermissionCheckHandler: (handler: () => boolean) => {
        checkHandler = handler;
      },
    } as unknown as Session;

    applySessionSecurity(session);

    const callback = vi.fn();
    requestHandler?.(null as never, null as never, callback as never);
    expect(callback).toHaveBeenCalledWith(false);
    expect(checkHandler?.()).toBe(false);
  });
});
