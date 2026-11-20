import { describe, expect, it } from 'vitest';
import {
  AdoError,
  ensureOk,
  mapHttpError,
  mapNetworkError,
  parseRetryAfter,
  warningForError,
} from '@main/azure/errors';

const NOW = '2026-11-20T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const MAX = 3_600_000;

describe('AdoError mapping', () => {
  it('maps permanent HTTP statuses', () => {
    expect(mapHttpError(400, {}, NOW, MAX)).toMatchObject({
      code: 'ADO_VALIDATION',
      retryable: false,
      status: 400,
    });
    expect(mapHttpError(401, {}, NOW, MAX).code).toBe('ADO_UNAUTHORIZED');
    expect(mapHttpError(403, {}, NOW, MAX).code).toBe('ADO_FORBIDDEN');
    expect(mapHttpError(404, {}, NOW, MAX).code).toBe('ADO_NOT_FOUND');
    expect(mapHttpError(409, {}, NOW, MAX).code).toBe('ADO_CONFLICT');
    expect(mapHttpError(302, {}, NOW, MAX)).toMatchObject({
      code: 'ADO_REDIRECT_BLOCKED',
      retryable: false,
    });
  });

  it('maps retryable statuses and Retry-After', () => {
    const limited = mapHttpError(429, { 'retry-after': '120' }, NOW, MAX);
    expect(limited).toMatchObject({ code: 'ADO_RATE_LIMITED', retryable: true });
    expect(limited.retryAfterUtc).toBe(new Date(NOW_MS + 120_000).toISOString());

    const server = mapHttpError(503, {}, NOW, MAX);
    expect(server).toMatchObject({ code: 'ADO_SERVER', retryable: true, status: 503 });

    const invalid = mapHttpError(200, {}, NOW, MAX);
    expect(invalid).toMatchObject({ code: 'ADO_INVALID_RESPONSE', retryable: true });
  });

  it('parses Retry-After as seconds, date, default and cap', () => {
    expect(parseRetryAfter({}, NOW, MAX).retryAfterMs).toBe(60_000);
    expect(parseRetryAfter({ 'retry-after': '0' }, NOW, MAX).retryAfterMs).toBe(0);
    expect(parseRetryAfter({ 'retry-after': '10' }, NOW, MAX).retryAfterMs).toBe(10_000);
    expect(
      parseRetryAfter({ 'retry-after': new Date(NOW_MS + 30_000).toUTCString() }, NOW, MAX)
        .retryAfterMs,
    ).toBe(30_000);
    expect(
      parseRetryAfter({ 'retry-after': new Date(NOW_MS - 30_000).toUTCString() }, NOW, MAX)
        .retryAfterMs,
    ).toBe(0);
    expect(parseRetryAfter({ 'retry-after': '999999' }, NOW, MAX).retryAfterMs).toBe(MAX);
    expect(parseRetryAfter({ 'retry-after': 'not-a-date' }, NOW, MAX).retryAfterMs).toBe(60_000);
  });

  it('maps network failures', () => {
    const timeout = new Error('aborted');
    timeout.name = 'TimeoutError';
    expect(mapNetworkError(timeout).code).toBe('ADO_TIMEOUT');

    const redirect = new Error('fetch failed: unexpected redirect');
    expect(mapNetworkError(redirect).code).toBe('ADO_REDIRECT_BLOCKED');

    expect(mapNetworkError(new TypeError('fetch failed')).code).toBe('ADO_NETWORK');
    const existing = new AdoError('ADO_SERVER', 'server', true);
    expect(mapNetworkError(existing)).toBe(existing);
  });

  it('checks 2xx responses', () => {
    const requestId = 'req';
    expect(() =>
      ensureOk(
        { status: 200, headers: {}, body: null, bytes: 0, requestId },
        { nowUtc: NOW, maxRetryAfterMs: MAX },
      ),
    ).not.toThrow();
    expect(() =>
      ensureOk(
        { status: 404, headers: {}, body: null, bytes: 0, requestId },
        { nowUtc: NOW, maxRetryAfterMs: MAX },
      ),
    ).toThrow(expect.objectContaining({ code: 'ADO_NOT_FOUND' }));
  });

  it('builds a warning from an error', () => {
    const error = new AdoError('ADO_UNAUTHORIZED', 'PAT expirado.', false, 401);
    expect(warningForError(error, 'renew-pat')).toMatchObject({
      code: 'ADO_UNAUTHORIZED',
      action: 'renew-pat',
      severity: 'error',
      retryAfterUtc: null,
    });
  });
});
