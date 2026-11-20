import { describe, expect, it, vi } from 'vitest';
import { WindowError } from '@main/windows/errors';
import { acquireSingleInstance } from '@main/windows/single-instance';

describe('single instance', () => {
  it('keeps running when the lock is acquired', () => {
    const app = {
      requestSingleInstanceLock: vi.fn(() => true),
      quit: vi.fn(),
    };

    expect(acquireSingleInstance(app)).toBe(true);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('quits the second instance when the lock is taken', () => {
    const app = {
      requestSingleInstanceLock: vi.fn(() => false),
      quit: vi.fn(),
    };

    expect(acquireSingleInstance(app)).toBe(false);
    expect(app.quit).toHaveBeenCalledOnce();
  });
});

describe('WindowError', () => {
  it('carries the window error code, name and cause', () => {
    const cause = new Error('root');
    const error = new WindowError('WINDOW_CREATE_FAILED', 'falhou', { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('WindowError');
    expect(error.code).toBe('WINDOW_CREATE_FAILED');
    expect(error.message).toBe('falhou');
    expect(error.cause).toBe(cause);
  });
});
