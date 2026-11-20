import type { PersistedScope } from '@shared/domain/store';
import { AdoError } from './errors';

export interface AdoUrlOptions {
  baseUrl: string;
  apiVersion: string;
}

export interface AdoEndpoint {
  url: string;
  route: string;
}

export interface AdoUrls {
  wiql: AdoEndpoint;
  workItems(ids: readonly number[]): AdoEndpoint;
  states(type: string): AdoEndpoint;
  details(id: number): AdoEndpoint;
  patch(id: number): AdoEndpoint;
  workItemUrl(id: number): string;
}

export const DEFAULT_ADO_URL_OPTIONS: AdoUrlOptions = {
  baseUrl: 'https://dev.azure.com',
  apiVersion: '7.1',
};

const WORK_ITEM_FIELDS = [
  'System.Id',
  'System.Title',
  'System.State',
  'System.WorkItemType',
  'System.TeamProject',
  'System.ChangedDate',
].join(',');

const CONTROL_CHARS_MAX_CODE = 0x1f;
const CONTROL_CHAR_DELETE = 0x7f;

function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= CONTROL_CHARS_MAX_CODE || code === CONTROL_CHAR_DELETE) {
      return true;
    }
  }
  return false;
}

function invalidInput(): AdoError {
  return new AdoError('ADO_INVALID_INPUT', 'Dados de conexão inválidos.', false);
}

export function validateOrganization(value: string): string {
  if (typeof value !== 'string') {
    throw invalidInput();
  }
  const organization = value.trim();
  if (
    organization.length < 1 ||
    organization.length > 128 ||
    hasControlChars(organization) ||
    /[\\/?#\s]/.test(organization)
  ) {
    throw invalidInput();
  }
  return organization;
}

export function validateProject(value: string): string {
  if (typeof value !== 'string') {
    throw invalidInput();
  }
  const project = value.trim();
  if (
    project.length < 1 ||
    project.length > 256 ||
    hasControlChars(project) ||
    /[\\/?#]/.test(project)
  ) {
    throw invalidInput();
  }
  return project;
}

export function validateWorkItemId(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw invalidInput();
  }
  return value;
}

export function validateBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalidInput();
  }

  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    (url.pathname !== '' && url.pathname !== '/') ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw invalidInput();
  }

  const host = url.hostname.toLowerCase();
  if (host !== 'dev.azure.com' && !host.endsWith('.visualstudio.com')) {
    throw invalidInput();
  }

  return `${url.protocol}//${url.host}`;
}

export function buildAdoUrls(
  scope: PersistedScope,
  options: AdoUrlOptions = DEFAULT_ADO_URL_OPTIONS,
): AdoUrls {
  const organization = encodeURIComponent(validateOrganization(scope.organization));
  const project = encodeURIComponent(validateProject(scope.project));
  const base = validateBaseUrl(options.baseUrl);
  const apiVersion = options.apiVersion;
  if (!/^\d+\.\d+$/.test(apiVersion)) {
    throw invalidInput();
  }

  const root = `${base}/${organization}/${project}/_apis`;
  const suffix = `api-version=${encodeURIComponent(apiVersion)}`;

  return {
    wiql: {
      url: `${root}/wit/wiql?${suffix}`,
      route: '/wit/wiql',
    },
    workItems(ids) {
      if (ids.length === 0) {
        throw invalidInput();
      }
      const validated = ids.map(validateWorkItemId);
      return {
        url: `${root}/wit/workitems?ids=${validated.join(',')}&fields=${encodeURIComponent(
          WORK_ITEM_FIELDS,
        )}&errorPolicy=Omit&${suffix}`,
        route: '/wit/workitems',
      };
    },
    states(type) {
      const workItemType = validateProject(type);
      return {
        url: `${root}/wit/workitemtypes/${encodeURIComponent(workItemType)}/states?${suffix}`,
        route: '/wit/workitemtypes/:type/states',
      };
    },
    details(id) {
      return {
        url: `${root}/wit/workitems/${validateWorkItemId(
          id,
        )}?fields=System.Description,Microsoft.VSTS.Common.AcceptanceCriteria&${suffix}`,
        route: '/wit/workitems/:id',
      };
    },
    patch(id) {
      return {
        url: `${root}/wit/workitems/${validateWorkItemId(id)}?${suffix}`,
        route: '/wit/workitems/:id',
      };
    },
    workItemUrl(id) {
      return `${base}/${organization}/${project}/_workitems/edit/${validateWorkItemId(id)}`;
    },
  };
}
