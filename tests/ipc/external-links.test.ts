import { describe, expect, it, vi } from 'vitest';
import {
  assertAllowedExternalUrl,
  openTokenPage,
  openWorkItem,
  tokenPageUrl,
  workItemUrl,
} from '@main/ipc/external-links';
import { IpcFailure } from '@main/ipc/ipc-errors';

const SCOPE = {
  organization: 'Contoso',
  project: 'My Project',
  scopeKey: 'contoso',
  projectKey: 'my project',
};

describe('external links', () => {
  it('builds work item and token URLs from the configured scope', () => {
    expect(workItemUrl(SCOPE, 1234)).toBe(
      'https://dev.azure.com/Contoso/My%20Project/_workitems/edit/1234',
    );
    expect(tokenPageUrl('Contoso')).toBe('https://dev.azure.com/Contoso/_usersSettings/tokens');
    expect(() => workItemUrl(SCOPE, 0)).toThrow();
  });

  it('accepts only HTTPS on the allowed host', () => {
    expect(() =>
      assertAllowedExternalUrl(
        'https://dev.azure.com/Contoso/Portal/_workitems/edit/1',
        'dev.azure.com',
      ),
    ).not.toThrow();

    for (const url of [
      'http://dev.azure.com/Contoso/Portal/_workitems/edit/1',
      'https://evil.example/Contoso/Portal/_workitems/edit/1',
      'https://user:pass@dev.azure.com/Contoso/Portal/_workitems/edit/1',
      'not a url',
    ]) {
      expect(() => assertAllowedExternalUrl(url, 'dev.azure.com')).toThrow(
        expect.objectContaining({ code: 'WINDOW_EXTERNAL_BLOCKED' }),
      );
    }

    expect(() =>
      assertAllowedExternalUrl(
        'https://dev.azure.com/Contoso/Portal/_workitems/edit/1',
        'other.example',
      ),
    ).toThrow(expect.objectContaining({ code: 'WINDOW_EXTERNAL_BLOCKED' }));
  });

  it('opens work items and token pages through the injected opener', async () => {
    const opener = vi.fn().mockResolvedValue(undefined);

    await openWorkItem(SCOPE, 1, opener, 'dev.azure.com');
    expect(opener).toHaveBeenCalledWith(
      'https://dev.azure.com/Contoso/My%20Project/_workitems/edit/1',
    );

    await openTokenPage('Contoso', opener, 'dev.azure.com');
    expect(opener).toHaveBeenCalledWith('https://dev.azure.com/Contoso/_usersSettings/tokens');
  });

  it('maps opener failures to a blocked external warning', async () => {
    const opener = vi.fn().mockRejectedValue(new Error('no browser'));

    await expect(openWorkItem(SCOPE, 1, opener, 'dev.azure.com')).rejects.toBeInstanceOf(
      IpcFailure,
    );
    await expect(openTokenPage('Contoso', opener, 'dev.azure.com')).rejects.toMatchObject({
      code: 'WINDOW_EXTERNAL_BLOCKED',
    });
  });
});
