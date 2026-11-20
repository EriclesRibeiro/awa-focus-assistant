import { describe, expect, it } from 'vitest';
import { SecurityPolicy } from '@main/ipc/security-policy';

describe('SecurityPolicy', () => {
  it('trusts only the dev origin and the role page in development', () => {
    const policy = new SecurityPolicy({ devOrigin: 'http://localhost:5173' });

    expect(policy.isTrustedFrame('http://localhost:5173/bar.html', 'bar')).toBe(true);
    expect(policy.isTrustedFrame('http://localhost:5173/settings.html', 'settings')).toBe(true);
    expect(policy.isTrustedFrame('http://localhost:5173/', 'bar')).toBe(true);
    expect(policy.isTrustedFrame('http://localhost:5173/index.html', 'settings')).toBe(true);
    expect(policy.isTrustedFrame('http://localhost:5173/bar.html', 'settings')).toBe(false);
    expect(policy.isTrustedFrame('http://localhost:5173/evil.html', 'bar')).toBe(false);
    expect(policy.isTrustedFrame('http://evil.example/bar.html', 'bar')).toBe(false);
    expect(policy.isTrustedFrame('http://user:pass@localhost:5173/bar.html', 'bar')).toBe(false);
    expect(policy.isTrustedFrame('javascript:alert(1)', 'bar')).toBe(false);
    expect(policy.isTrustedFrame('data:text/html,x', 'bar')).toBe(false);
  });

  it('trusts only renderer files in production', () => {
    const policy = new SecurityPolicy({ devOrigin: null });

    expect(policy.isTrustedFrame('file:///C:/app/out/renderer/bar.html', 'bar')).toBe(true);
    expect(policy.isTrustedFrame('file:///C:/app/out/renderer/settings.html', 'settings')).toBe(
      true,
    );
    expect(policy.isTrustedFrame('file:///C:/app/out/renderer/index.html', 'bar')).toBe(true);
    expect(policy.isTrustedFrame('file:///C:/app/out/renderer/bar.html', 'settings')).toBe(false);
    expect(policy.isTrustedFrame('file:///etc/passwd', 'bar')).toBe(false);
    expect(policy.isTrustedFrame('https://dev.azure.com/renderer/bar.html', 'bar')).toBe(false);
    expect(policy.isTrustedFrame('not a url', 'bar')).toBe(false);
  });

  it('fails closed when the dev origin is malformed', () => {
    const policy = new SecurityPolicy({ devOrigin: 'not a url' });
    expect(policy.isTrustedFrame('http://localhost:5173/bar.html', 'bar')).toBe(false);
  });
});
