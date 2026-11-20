import { describe, expect, it } from 'vitest';
import { classifyKeyringFailure, KeyringError } from '@main/secrets/keyring-port';

describe('keyring error classification', () => {
  it('recognizes a missing entry', () => {
    expect(classifyKeyringFailure(new Error('NoEntry')).kind).toBe('not-found');
    expect(classifyKeyringFailure(new Error('no entry')).kind).toBe('not-found');
  });

  it('maps binding failures to stable kinds', () => {
    expect(classifyKeyringFailure(new Error('Ambiguous')).kind).toBe('ambiguous');
    expect(classifyKeyringFailure(new Error('PlatformFailure')).kind).toBe('unavailable');
    expect(classifyKeyringFailure(new Error('NoStorageAccess')).kind).toBe('unavailable');
    expect(classifyKeyringFailure(new Error('NotSupportedByStore')).kind).toBe('unavailable');
    expect(classifyKeyringFailure(new Error('BadEncoding')).kind).toBe('invalid-input');
    expect(classifyKeyringFailure(new Error('TooLong')).kind).toBe('invalid-input');
    expect(classifyKeyringFailure(new Error('Invalid')).kind).toBe('invalid-input');
    expect(classifyKeyringFailure(new Error('Io')).kind).toBe('io');
    expect(classifyKeyringFailure(new Error('IO: broken pipe')).kind).toBe('io');
  });

  it('keeps an existing KeyringError and falls back to unknown', () => {
    const error = new KeyringError('ambiguous', 'duplicated');
    expect(classifyKeyringFailure(error)).toEqual({ kind: 'ambiguous', message: 'duplicated' });
    expect(classifyKeyringFailure(new Error('something else')).kind).toBe('unknown');
    expect(classifyKeyringFailure('plain string').kind).toBe('unknown');
  });
});
