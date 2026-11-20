import { describe, expect, it } from 'vitest';
import { SecretError } from '@main/secrets/secret-errors';
import { buildSecretTarget, hasControlChars, normalizeScopeKey } from '@main/secrets/secret-scope';

describe('secret-scope', () => {
  it('normalizes the organization and builds the stable target', () => {
    const target = buildSecretTarget({ organization: '  Contoso  ', scopeKey: 'ignored' });

    expect(target).toEqual({
      target: 'AWA/AzureDevOps/contoso',
      service: 'AWA',
      username: 'contoso',
      scopeKey: 'contoso',
    });
  });

  it('accepts custom service and prefix options', () => {
    expect(
      buildSecretTarget(
        { organization: 'Contoso', scopeKey: 'contoso' },
        { service: 'Custom', targetPrefix: 'Prefix/', maxTargetLength: 64 },
      ),
    ).toMatchObject({
      target: 'Prefix/contoso',
      service: 'Custom',
      username: 'contoso',
    });
  });

  it('detects control characters', () => {
    expect(hasControlChars('contoso')).toBe(false);
    expect(hasControlChars('con\u0000toso')).toBe(true);
    expect(hasControlChars('con\u007ftoso')).toBe(true);
  });

  it('rejects an empty or oversized organization', () => {
    expect(() => normalizeScopeKey('   ')).toThrow(SecretError);
    expect(() => normalizeScopeKey('a'.repeat(65))).toThrow(
      expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }),
    );
    expect(() => normalizeScopeKey('con\u0001toso')).toThrow(
      expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }),
    );
    expect(() => normalizeScopeKey(42 as never)).toThrow(
      expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }),
    );
  });

  it('rejects an invalid service and an oversized target', () => {
    expect(() =>
      buildSecretTarget({ organization: 'Contoso', scopeKey: 'contoso' }, { service: '   ' }),
    ).toThrow(expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }));

    expect(() =>
      buildSecretTarget({ organization: 'Contoso', scopeKey: 'contoso' }, { maxTargetLength: 5 }),
    ).toThrow(expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }));
  });
});
