import type { SecretScope } from '@shared/domain/secret';
import { SecretError } from './secret-errors';

export interface SecretTarget {
  target: string;
  service: string;
  username: string;
  scopeKey: string;
}

export interface SecretTargetOptions {
  service: string;
  targetPrefix: string;
  maxTargetLength: number;
}

export const DEFAULT_SECRET_TARGET_OPTIONS: SecretTargetOptions = {
  service: 'AWA',
  targetPrefix: 'AWA/AzureDevOps/',
  maxTargetLength: 256,
};

const CONTROL_CHARS_MAX_CODE = 0x1f;
const CONTROL_CHAR_DELETE = 0x7f;

export function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= CONTROL_CHARS_MAX_CODE || code === CONTROL_CHAR_DELETE) {
      return true;
    }
  }
  return false;
}

export function normalizeScopeKey(organization: string): string {
  if (typeof organization !== 'string') {
    throw new SecretError('SECRET_INVALID_INPUT', 'Organização inválida.');
  }

  const scopeKey = organization.trim().toLowerCase();
  if (scopeKey.length < 1 || scopeKey.length > 64) {
    throw new SecretError('SECRET_INVALID_INPUT', 'Organização inválida.');
  }
  if (hasControlChars(scopeKey)) {
    throw new SecretError('SECRET_INVALID_INPUT', 'Organização inválida.');
  }

  return scopeKey;
}

export function buildSecretTarget(
  scope: SecretScope,
  options: Partial<SecretTargetOptions> = {},
): SecretTarget {
  const resolved: SecretTargetOptions = { ...DEFAULT_SECRET_TARGET_OPTIONS, ...options };
  const scopeKey = normalizeScopeKey(scope.organization);
  const service = resolved.service.trim();

  if (service.length < 1 || service.length > 64 || hasControlChars(service)) {
    throw new SecretError('SECRET_INVALID_INPUT', 'Serviço do cofre inválido.');
  }

  const target = `${resolved.targetPrefix}${scopeKey}`;
  if (target.length > resolved.maxTargetLength) {
    throw new SecretError('SECRET_INVALID_INPUT', 'Alvo do cofre inválido.');
  }

  return { target, service, username: scopeKey, scopeKey };
}
