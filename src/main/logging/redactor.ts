import type { LogFields } from '@shared/contracts/logging';

const PROHIBITED_KEYS = new Set([
  'pat',
  'token',
  'authorization',
  'password',
  'secret',
  'credential',
  'cookie',
  'setcookie',
  'title',
  'description',
  'acceptance',
  'acceptancecriteria',
  'body',
  'requestbody',
  'responsebody',
  'stack',
  '__proto__',
  'constructor',
  'prototype',
]);

const AUTH_HEADER_PATTERN = /\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]+/gi;
const TRUNCATION_MARKER = '…[truncated]';
const DEFAULT_MAX_FIELD_CHARS = 2048;
const DEFAULT_MAX_SECRETS = 5;

export interface RedactionResult {
  fields: LogFields;
  invalidFields: number;
}

export class Redactor {
  private secrets: string[] = [];

  constructor(
    private readonly maxFieldChars = DEFAULT_MAX_FIELD_CHARS,
    private readonly maxSecrets = DEFAULT_MAX_SECRETS,
  ) {}

  register(value: string): void {
    if (typeof value !== 'string' || value.length === 0) {
      return;
    }

    const existing = this.secrets.indexOf(value);
    if (existing !== -1) {
      this.secrets.splice(existing, 1);
    }
    this.secrets.push(value);
    if (this.secrets.length > this.maxSecrets) {
      this.secrets.shift();
    }
  }

  redact(fields: LogFields): RedactionResult {
    const result: LogFields = {};
    let invalidFields = 0;
    const secrets = [...this.secrets].sort((left, right) => right.length - left.length);

    for (const [key, value] of Object.entries(fields)) {
      if (isProhibitedKey(key)) {
        continue;
      }
      if (value === undefined) {
        continue;
      }
      if (value === null) {
        result[key] = null;
        continue;
      }
      if (typeof value === 'number') {
        result[key] = Number.isFinite(value) ? value : null;
        continue;
      }
      if (typeof value === 'boolean') {
        result[key] = value;
        continue;
      }
      if (typeof value === 'string') {
        result[key] = this.sanitizeString(value, secrets);
        continue;
      }

      invalidFields += 1;
    }

    return { fields: result, invalidFields };
  }

  private sanitizeString(value: string, secrets: readonly string[]): string {
    let sanitized = value;
    for (const secret of secrets) {
      sanitized = sanitized.split(secret).join('[REDACTED]');
    }
    sanitized = sanitized.replace(AUTH_HEADER_PATTERN, '$1 [REDACTED]');

    if (sanitized.length > this.maxFieldChars) {
      sanitized = truncate(sanitized, this.maxFieldChars);
    }
    return sanitized;
  }
}

export function isProhibitedKey(key: string): boolean {
  return PROHIBITED_KEYS.has(normalizeKey(key));
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_\-\s]+/g, '');
}

function truncate(value: string, maxChars: number): string {
  if (maxChars <= TRUNCATION_MARKER.length) {
    return value.slice(0, maxChars);
  }
  return `${value.slice(0, maxChars - TRUNCATION_MARKER.length)}${TRUNCATION_MARKER}`;
}
