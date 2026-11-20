import { describe, expect, it } from 'vitest';
import { devCsp, prodCsp } from '@shared/security/csp';

describe('CSP', () => {
  it('locks down production', () => {
    expect(prodCsp).toContain("connect-src 'none'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("script-src 'self'");
    expect(prodCsp).not.toContain('unsafe-eval');
  });

  it('allows HMR only in development', () => {
    expect(devCsp).toContain('ws:');
    expect(devCsp).toContain('http:');
    expect(devCsp).not.toContain('unsafe-eval');
  });
});
