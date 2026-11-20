import type { PersistedScope } from '@shared/domain/store';
import { validateWorkItemId } from '../azure/ado-urls';
import { IpcFailure } from './ipc-errors';

export const DEFAULT_EXTERNAL_HOST = 'dev.azure.com';

export function workItemUrl(scope: PersistedScope, workItemId: number): string {
  const id = validateWorkItemId(workItemId);
  const organization = encodeURIComponent(scope.organization);
  const project = encodeURIComponent(scope.project);
  return `https://${DEFAULT_EXTERNAL_HOST}/${organization}/${project}/_workitems/edit/${id}`;
}

export function tokenPageUrl(organization: string): string {
  return `https://${DEFAULT_EXTERNAL_HOST}/${encodeURIComponent(
    organization,
  )}/_usersSettings/tokens`;
}

export function assertAllowedExternalUrl(url: string, allowedHost: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new IpcFailure('WINDOW_EXTERNAL_BLOCKED', 'Link externo bloqueado.', false);
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== allowedHost ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    throw new IpcFailure('WINDOW_EXTERNAL_BLOCKED', 'Link externo bloqueado.', false);
  }
}

export async function openWorkItem(
  scope: PersistedScope,
  workItemId: number,
  openExternal: (url: string) => Promise<void>,
  allowedHost: string,
): Promise<void> {
  const url = workItemUrl(scope, workItemId);
  assertAllowedExternalUrl(url, allowedHost);
  try {
    await openExternal(url);
  } catch {
    throw new IpcFailure('WINDOW_EXTERNAL_BLOCKED', 'Não foi possível abrir o link.', false);
  }
}

export async function openTokenPage(
  organization: string,
  openExternal: (url: string) => Promise<void>,
  allowedHost: string,
): Promise<void> {
  const url = tokenPageUrl(organization);
  assertAllowedExternalUrl(url, allowedHost);
  try {
    await openExternal(url);
  } catch {
    throw new IpcFailure('WINDOW_EXTERNAL_BLOCKED', 'Não foi possível abrir o link.', false);
  }
}
