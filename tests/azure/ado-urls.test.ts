import { describe, expect, it } from 'vitest';
import type { PersistedScope } from '@shared/domain/store';
import {
  buildAdoUrls,
  validateBaseUrl,
  validateOrganization,
  validateProject,
  validateWorkItemId,
} from '@main/azure/ado-urls';
import { AdoError } from '@main/azure/errors';

const scope: PersistedScope = {
  organization: 'Contoso',
  project: 'Portal',
  scopeKey: 'contoso',
  projectKey: 'portal',
};

describe('ado-urls', () => {
  it('builds the documented endpoints with api-version 7.1', () => {
    const urls = buildAdoUrls(scope);

    expect(urls.wiql).toEqual({
      url: 'https://dev.azure.com/Contoso/Portal/_apis/wit/wiql?api-version=7.1',
      route: '/wit/wiql',
    });
    expect(urls.workItems([1, 2]).url).toContain('ids=1,2');
    expect(urls.workItems([1, 2]).url).toContain('errorPolicy=Omit');
    expect(urls.states('User Story').url).toContain(
      '/wit/workitemtypes/User%20Story/states?api-version=7.1',
    );
    expect(urls.details(42).url).toContain('/wit/workitems/42?fields=');
    expect(urls.patch(42)).toEqual({
      url: 'https://dev.azure.com/Contoso/Portal/_apis/wit/workitems/42?api-version=7.1',
      route: '/wit/workitems/:id',
    });
    expect(urls.workItemUrl(42)).toBe('https://dev.azure.com/Contoso/Portal/_workitems/edit/42');
  });

  it('encodes project names with spaces', () => {
    const urls = buildAdoUrls({ ...scope, project: 'My Project' });
    expect(urls.wiql.url).toContain('/My%20Project/');
  });

  it('validates organization, project and base URL', () => {
    expect(validateOrganization('  Contoso  ')).toBe('Contoso');
    expect(validateProject(' Portal ')).toBe('Portal');
    expect(() => validateOrganization('')).toThrow(AdoError);
    expect(() => validateOrganization('con/toso')).toThrow(AdoError);
    expect(() => validateOrganization('con toso')).toThrow(AdoError);
    expect(() => validateProject('por/tal')).toThrow(AdoError);
    expect(() => validateProject('a'.repeat(257))).toThrow(AdoError);

    expect(validateBaseUrl('https://dev.azure.com')).toBe('https://dev.azure.com');
    expect(validateBaseUrl('https://contoso.visualstudio.com')).toBe(
      'https://contoso.visualstudio.com',
    );
    expect(() => validateBaseUrl('http://dev.azure.com')).toThrow(AdoError);
    expect(() => validateBaseUrl('https://evil.example')).toThrow(AdoError);
    expect(() => validateBaseUrl('https://dev.azure.com/path')).toThrow(AdoError);
  });

  it('rejects invalid work item ids and api versions', () => {
    expect(validateWorkItemId(1)).toBe(1);
    expect(() => validateWorkItemId(0)).toThrow(AdoError);
    expect(() => validateWorkItemId(1.5)).toThrow(AdoError);
    expect(() =>
      buildAdoUrls(scope, { baseUrl: 'https://dev.azure.com', apiVersion: 'v1' }),
    ).toThrow(AdoError);
    expect(() =>
      buildAdoUrls(scope, { baseUrl: 'https://dev.azure.com', apiVersion: '7.1-beta' }),
    ).toThrow(AdoError);
  });
});
