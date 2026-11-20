import { describe, expect, it } from 'vitest';
import { readInt, readLogLevel, readString } from '@main/bootstrap/env';

describe('bootstrap env helpers', () => {
  it('reads strings with trimming and fallback', () => {
    expect(readString({ KEY: '  value  ' }, 'KEY', 'fallback')).toBe('value');
    expect(readString({ KEY: '   ' }, 'KEY', 'fallback')).toBe('fallback');
    expect(readString({}, 'KEY', 'fallback')).toBe('fallback');
  });

  it('reads positive safe integers and falls back on invalid values', () => {
    expect(readInt({ KEY: '42' }, 'KEY', 7)).toBe(42);
    expect(readInt({ KEY: '0' }, 'KEY', 7, 1)).toBe(7);
    expect(readInt({ KEY: '-1' }, 'KEY', 7)).toBe(7);
    expect(readInt({ KEY: 'abc' }, 'KEY', 7)).toBe(7);
    expect(readInt({ KEY: '1.5' }, 'KEY', 7)).toBe(7);
    expect(readInt({ KEY: '99999999999999999999' }, 'KEY', 7)).toBe(7);
    expect(readInt({}, 'KEY', 7)).toBe(7);
  });

  it('reads a known log level', () => {
    expect(readLogLevel({ KEY: 'DEBUG' }, 'KEY', 'info')).toBe('debug');
    expect(readLogLevel({ KEY: 'warn' }, 'KEY', 'info')).toBe('warn');
    expect(readLogLevel({ KEY: 'verbose' }, 'KEY', 'info')).toBe('info');
    expect(readLogLevel({}, 'KEY', 'info')).toBe('info');
  });
});
