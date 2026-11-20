import { describe, expect, it } from 'vitest';
import { Redactor } from '@main/logging/redactor';

const PAT = 'awa-test-pat-abcdef';

describe('Redactor', () => {
  it('removes prohibited keys regardless of casing and separators', () => {
    const redactor = new Redactor();
    const result = redactor.redact({
      pat: 'x',
      Authorization: 'Basic abc',
      acceptance_criteria: 'x',
      'set-cookie': 'x',
      title: 'CONFIDENCIAL',
      description: 'secret',
      body: 'secret',
      requestBody: 'secret',
      response_body: 'secret',
      stack: 'Error',
      ok: 'value',
      count: 3,
      flag: true,
      empty: null,
      missing: undefined,
    });

    expect(result.fields).toEqual({ ok: 'value', count: 3, flag: true, empty: null });
    expect(result.invalidFields).toBe(0);
  });

  it('replaces registered secrets in any field', () => {
    const redactor = new Redactor();
    redactor.register(PAT);

    const result = redactor.redact({
      note: `token=${PAT}`,
      nested: `prefix ${PAT} suffix`,
    });

    expect(result.fields).toEqual({
      note: 'token=[REDACTED]',
      nested: 'prefix [REDACTED] suffix',
    });
  });

  it('replaces Basic and Bearer headers', () => {
    const redactor = new Redactor();
    const result = redactor.redact({
      text: 'Authorization: Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==',
      other: 'Bearer abc.def-123',
    });

    expect(result.fields.text).toBe('Authorization: Basic [REDACTED]');
    expect(result.fields.other).toBe('Bearer [REDACTED]');
  });

  it('truncates long strings', () => {
    const redactor = new Redactor(100);
    const result = redactor.redact({ value: 'x'.repeat(10_000) });

    expect(result.fields.value).toBeTypeOf('string');
    expect(result.fields.value).toHaveLength(100);
    expect(result.fields.value).toMatch(/…\[truncated\]$/);
  });

  it('drops objects, arrays and functions and counts them', () => {
    const redactor = new Redactor();
    const result = redactor.redact({
      object: { nested: true } as never,
      array: [1, 2] as never,
      fn: (() => undefined) as never,
      ok: 'value',
    });

    expect(result.fields).toEqual({ ok: 'value' });
    expect(result.invalidFields).toBe(3);
  });

  it('keeps only the most recent registered secrets', () => {
    const redactor = new Redactor(2048, 2);
    redactor.register('s1');
    redactor.register('s2');
    redactor.register('s3');

    const result = redactor.redact({ value: 's1 s2 s3' });

    expect(result.fields.value).toBe('s1 [REDACTED] [REDACTED]');
  });

  it('preserves null and normalizes non-finite numbers', () => {
    const redactor = new Redactor();
    const result = redactor.redact({ empty: null, nan: Number.NaN, infinite: Infinity });

    expect(result.fields).toEqual({ empty: null, nan: null, infinite: null });
  });

  it('ignores dangerous prototype keys and empty registrations', () => {
    const redactor = new Redactor();
    redactor.register('');
    const result = redactor.redact({
      __proto__: 'x',
      constructor: 'x',
      prototype: 'x',
      value: 'ok',
    });

    expect(result.fields).toEqual({ value: 'ok' });
  });
});
