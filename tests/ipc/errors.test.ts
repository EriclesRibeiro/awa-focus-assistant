import { describe, expect, it } from 'vitest';
import {
  busy,
  invalidArgument,
  IpcFailure,
  payloadTooLarge,
  rateLimited,
  toIpcError,
  unauthorized,
} from '@main/ipc/ipc-errors';
import { InFlight } from '@main/ipc/in-flight';
import { RateLimiter } from '@main/ipc/rate-limit';

describe('IpcFailure and toIpcError', () => {
  it('converts infrastructure failures without payload data', () => {
    expect(toIpcError(unauthorized())).toMatchObject({
      code: 'IPC_UNAUTHORIZED',
      retryable: false,
    });
    expect(toIpcError(invalidArgument(['workItemId']))).toMatchObject({
      code: 'IPC_INVALID_ARGUMENT',
      details: ['workItemId'],
    });
    expect(toIpcError(rateLimited(250))).toMatchObject({
      code: 'IPC_RATE_LIMITED',
      retryable: true,
      retryAfterMs: 250,
    });
    expect(toIpcError(busy(1000))).toMatchObject({
      code: 'IPC_BUSY',
      retryable: true,
      retryAfterMs: 1000,
    });
    expect(toIpcError(payloadTooLarge()).code).toBe('IPC_PAYLOAD_TOO_LARGE');
    expect(toIpcError(new IpcFailure('IPC_X', 'message', false, undefined, ['a']))).toEqual({
      code: 'IPC_X',
      message: 'message',
      retryable: false,
      details: ['a'],
    });
  });

  it('preserves domain error codes and retryability', () => {
    const error = Object.assign(new Error('server'), {
      code: 'ADO_SERVER',
      retryable: true,
    });
    expect(toIpcError(error)).toEqual({
      code: 'ADO_SERVER',
      message: 'server',
      retryable: true,
    });

    expect(toIpcError(Object.assign(new Error(''), { code: 'STORE_READ_ONLY' }))).toMatchObject({
      code: 'STORE_READ_ONLY',
      message: 'Falha na operação.',
      retryable: false,
    });
  });

  it('maps unknown errors to IPC_INTERNAL', () => {
    expect(toIpcError(new Error('boom'))).toEqual({
      code: 'IPC_INTERNAL',
      message: 'Falha interna na IPC.',
      retryable: false,
    });
    expect(toIpcError('plain')).toMatchObject({ code: 'IPC_INTERNAL' });
    expect(toIpcError(null)).toMatchObject({ code: 'IPC_INTERNAL' });
  });
});

describe('InFlight', () => {
  it('marks a key busy while the operation runs and clears afterwards', async () => {
    const inFlight = new InFlight();

    expect(inFlight.isBusy('key')).toBe(false);
    const operation = inFlight.run('key', () => {
      expect(inFlight.isBusy('key')).toBe(true);
      return Promise.resolve('done');
    });

    await expect(operation).resolves.toBe('done');
    expect(inFlight.isBusy('key')).toBe(false);
  });

  it('clears the key when the operation rejects', async () => {
    const inFlight = new InFlight();
    await expect(inFlight.run('key', () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom',
    );
    expect(inFlight.isBusy('key')).toBe(false);
  });
});

describe('RateLimiter', () => {
  const limiter = new RateLimiter({
    readPerSec: 20,
    readBurst: 40,
    mutatingPerSec: 5,
    mutatingBurst: 10,
  });

  it('allows the initial mutating burst and then refills', () => {
    for (let index = 0; index < 10; index += 1) {
      expect(limiter.consume('w:mutating', 'mutating', 0).allowed).toBe(true);
    }

    const limited = limiter.consume('w:mutating', 'mutating', 0);
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterMs).toBeGreaterThan(0);

    expect(limiter.consume('w:mutating', 'mutating', 1000).allowed).toBe(true);
  });

  it('keeps read and mutating buckets independent', () => {
    for (let index = 0; index < 40; index += 1) {
      expect(limiter.consume('other:read', 'read', 0).allowed).toBe(true);
    }
    expect(limiter.consume('other:read', 'read', 0).allowed).toBe(false);
    expect(limiter.consume('other:mutating', 'mutating', 0).allowed).toBe(true);
  });
});
