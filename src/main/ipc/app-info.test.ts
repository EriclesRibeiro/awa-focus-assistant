import { describe, expect, it } from 'vitest';
import { createAppInfo } from './app-info';

describe('createAppInfo', () => {
  it('returns the app version and platform', () => {
    expect(createAppInfo('1.2.3', 'win32')).toEqual({
      version: '1.2.3',
      platform: 'win32',
    });
  });
});
