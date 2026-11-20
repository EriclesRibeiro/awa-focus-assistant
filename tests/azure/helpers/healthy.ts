import type { HttpRequest } from '@main/azure/http-client';
import type { FakeResponse, FakeHttpClient } from './fake-http-client';

export interface FixtureItem {
  id: number;
  title: string;
  state: string;
  type: string;
  project?: string;
}

export interface FixtureState {
  name: string;
  category: string;
}

export const DEFAULT_STATES: Record<string, FixtureState[]> = {
  Task: [
    { name: 'New', category: 'Proposed' },
    { name: 'Active', category: 'InProgress' },
    { name: 'Closed', category: 'Completed' },
    { name: 'Removed', category: 'Removed' },
  ],
  Bug: [
    { name: 'New', category: 'Proposed' },
    { name: 'Active', category: 'InProgress' },
    { name: 'Resolved', category: 'Resolved' },
    { name: 'Closed', category: 'Completed' },
  ],
};

export const DEFAULT_ITEMS: FixtureItem[] = [
  { id: 1, title: 'Task 1', state: 'Active', type: 'Task' },
  { id: 2, title: 'Closed task', state: 'Closed', type: 'Task' },
  { id: 3, title: 'New bug', state: 'New', type: 'Bug' },
  { id: 4, title: 'Removed task', state: 'Removed', type: 'Task' },
  { id: 5, title: 'New task', state: 'New', type: 'Task' },
];

export function parseRequestJson(request: HttpRequest): Record<string, unknown> {
  if (!request.body) {
    return {};
  }
  return JSON.parse(request.body) as Record<string, unknown>;
}

export function isValidationRequest(request: HttpRequest): boolean {
  const query =
    typeof parseRequestJson(request).query === 'string'
      ? String(parseRequestJson(request).query)
      : '';
  return query.includes('= -1');
}

export function installHealthyHandlers(
  client: FakeHttpClient,
  overrides: {
    items?: FixtureItem[];
    states?: Record<string, FixtureState[]>;
    details?: (request: HttpRequest) => FakeResponse;
    patch?: (request: HttpRequest) => FakeResponse;
  } = {},
): void {
  const items = overrides.items ?? DEFAULT_ITEMS;
  const states = overrides.states ?? DEFAULT_STATES;

  client.on('/wit/wiql', (request) => {
    if (isValidationRequest(request)) {
      return { body: { workItems: [] } };
    }
    return { body: { workItems: items.map((item) => ({ id: item.id })) } };
  });

  client.on('/wit/workitems', (request) => {
    const ids =
      new URL(request.url).searchParams
        .get('ids')
        ?.split(',')
        .map((value) => Number(value)) ?? [];
    const value = ids.flatMap((id) => {
      const item = items.find((candidate) => candidate.id === id);
      if (!item) {
        return [];
      }
      return [
        {
          id: item.id,
          fields: {
            'System.Title': item.title,
            'System.State': item.state,
            'System.WorkItemType': item.type,
            'System.TeamProject': item.project ?? 'Portal',
            'System.ChangedDate': '2026-11-20T12:00:00.000Z',
          },
        },
      ];
    });
    return { body: { count: value.length, value } };
  });

  client.on('/wit/workitemtypes/:type/states', (request) => {
    const match = /workitemtypes\/([^/]+)\/states/.exec(request.url);
    const type = match ? decodeURIComponent(match[1] ?? '') : '';
    return { body: { count: (states[type] ?? []).length, value: states[type] ?? [] } };
  });

  client.on('/wit/workitems/:id', (request) => {
    const match = /workitems\/(\d+)/.exec(request.url);
    const id = match ? Number(match[1]) : 0;
    if (request.method === 'PATCH') {
      if (overrides.patch) {
        return overrides.patch(request);
      }
      return { body: { id, fields: { 'System.State': 'Active' } } };
    }
    if (overrides.details) {
      return overrides.details(request);
    }
    return {
      body: {
        id,
        fields: {
          'System.Description': '<div>Description</div>',
          'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Done</li></ul>',
        },
      },
    };
  });
}
