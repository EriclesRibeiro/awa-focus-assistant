import { describe, expect, it } from 'vitest';
import { htmlToText, parseDetailsBody } from '@main/azure/details';
import { AdoError } from '@main/azure/errors';
import { inProgressState, parseStates, resolveCategory, toCategory } from '@main/azure/states';
import { parseWorkItemBatch } from '@main/azure/work-items';
import { parseWiql } from '@main/azure/wiql';

describe('gateway parsers', () => {
  it('parses, deduplicates and truncates WIQL ids', () => {
    const body = {
      workItems: [{ id: 3 }, { id: 1 }, { id: 3 }, { id: 2 }],
    };

    expect(parseWiql(body, 10)).toEqual({ ids: [3, 1, 2], truncated: false });
    expect(parseWiql(body, 2)).toEqual({ ids: [3, 1], truncated: true });
    expect(() => parseWiql({}, 10)).toThrow(AdoError);
  });

  it('parses work item batches and counts invalid items', () => {
    const body = {
      value: [
        {
          id: 1,
          fields: {
            'System.Title': 'Task 1',
            'System.State': 'Active',
            'System.WorkItemType': 'Task',
            'System.TeamProject': 'Portal',
            'System.ChangedDate': '2026-11-20T12:00:00.000Z',
          },
        },
        { id: 'bad', fields: {} },
        {
          id: 2,
          fields: {
            'System.Title': 'Task 2',
            'System.State': 'New',
            'System.WorkItemType': 'Bug',
            'System.ChangedDate': 'not-a-date',
          },
        },
      ],
    };

    const parsed = parseWorkItemBatch(body);

    expect(parsed.invalid).toBe(1);
    expect(parsed.items).toEqual([
      {
        workItemId: 1,
        title: 'Task 1',
        state: 'Active',
        workItemType: 'Task',
        project: 'Portal',
        changedAtUtc: '2026-11-20T12:00:00.000Z',
      },
      {
        workItemId: 2,
        title: 'Task 2',
        state: 'New',
        workItemType: 'Bug',
        project: null,
        changedAtUtc: null,
      },
    ]);
    expect(() => parseWorkItemBatch({})).toThrow(AdoError);
  });

  it('maps state categories and chooses the first InProgress', () => {
    const states = parseStates({
      value: [
        { name: 'New', category: 'Proposed' },
        { name: 'Active', category: 'InProgress' },
        { name: 'Doing', category: 'InProgress' },
        { name: 'Closed', category: 'Completed' },
        { name: 'Removed', category: 'Removed' },
        { name: 'Weird', category: 'SomethingElse' },
      ],
    });

    expect(states.map((state) => state.category)).toEqual([
      'Proposed',
      'InProgress',
      'InProgress',
      'Completed',
      'Removed',
      'Unknown',
    ]);
    expect(inProgressState(states)).toBe('Active');
    expect(resolveCategory(states, 'Active')).toBe('InProgress');
    expect(resolveCategory(states, 'active')).toBe('InProgress');
    expect(resolveCategory(states, 'Missing')).toBe('Unknown');
    expect(toCategory(undefined)).toBe('Unknown');
    expect(() => parseStates({})).toThrow(AdoError);
  });

  it('parses details fields defensively', () => {
    expect(
      parseDetailsBody({
        fields: {
          'System.Description': '<div>Hello</div>',
          'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Done</li></ul>',
        },
      }),
    ).toEqual({
      descriptionHtml: '<div>Hello</div>',
      acceptanceHtml: '<ul><li>Done</li></ul>',
    });
    expect(parseDetailsBody({})).toEqual({ descriptionHtml: '', acceptanceHtml: '' });
    expect(parseDetailsBody({ fields: { 'System.Description': 42 } })).toEqual({
      descriptionHtml: '',
      acceptanceHtml: '',
    });
  });

  it('converts hostile HTML to plain text', () => {
    const text = htmlToText(
      '<div>Hello <b>world</b><script>alert(1)</script><style>.x{}</style>' +
        '<iframe src="x"></iframe><object data="x"></object><embed src="x">' +
        '<img src="x" onerror="alert(2)"><a href="javascript:alert(3)">Link</a></div>',
      1000,
    );

    expect(text).toContain('Hello world');
    expect(text).toContain('Link');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('javascript');
    expect(text).not.toContain('<');
    expect(text).not.toContain('iframe');
  });

  it('decodes entities, normalizes whitespace and caps the result', () => {
    expect(htmlToText('<p>Frete &lt; 10 kg</p>', 1000)).toBe('Frete < 10 kg');
    expect(htmlToText('<p>A</p><p></p><p></p><p>B</p>', 1000)).toBe('A\n\nB');
    expect(htmlToText('<p>Hello world</p>', 5)).toBe('Hello');
    expect(htmlToText('', 1000)).toBe('');
    expect(htmlToText('<div>Hello<b>world', 1000)).toContain('Hello');
  });
});
