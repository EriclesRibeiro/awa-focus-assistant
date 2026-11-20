import type { WindowRole } from '@shared/contracts/ipc';

export interface SecurityPolicyOptions {
  devOrigin: string | null;
}

export class SecurityPolicy {
  constructor(private readonly options: SecurityPolicyOptions) {}

  isTrustedFrame(url: string, role: WindowRole): boolean {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }

    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }

    if (this.options.devOrigin) {
      let dev: URL;
      try {
        dev = new URL(this.options.devOrigin);
      } catch {
        return false;
      }
      if (parsed.origin !== dev.origin) {
        return false;
      }
      const pathname = parsed.pathname.replace(/\/{2,}/g, '/');
      return pathname === '/' || pathname === '/index.html' || pathname === `/${role}.html`;
    }

    if (parsed.protocol !== 'file:') {
      return false;
    }

    const path = parsed.pathname.replace(/\\/g, '/');
    return path.endsWith(`/renderer/${role}.html`) || path.endsWith('/renderer/index.html');
  }
}
