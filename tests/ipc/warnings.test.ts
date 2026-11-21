import { describe, expect, it } from 'vitest';
import type { AdoWarning } from '@shared/domain/ado';
import type { FocusWarning, StoreWarning } from '@shared/domain/focus';
import { WarningCollector } from '@main/ipc/warnings';

const ADO_WARNING: AdoWarning = {
  code: 'ADO_OFFLINE',
  severity: 'warn',
  message: 'offline',
  action: 'retry',
  workItemId: 7,
};

const FOCUS_WARNING: FocusWarning = {
  code: 'FOCUS_CHECKPOINT_FAILED',
  severity: 'warn',
  message: 'checkpoint failed',
  atUtc: '2026-11-20T12:00:00.000Z',
};

const STORE_WARNING: StoreWarning = {
  code: 'STORE_READ_ONLY',
  severity: 'warn',
  atUtc: '2026-11-20T12:00:00.000Z',
  file: 'state',
};

describe('WarningCollector', () => {
  it('maps domain warnings and deduplicates by id', () => {
    const collector = new WarningCollector();
    collector.push([ADO_WARNING, FOCUS_WARNING, STORE_WARNING]);

    expect(collector.list()).toEqual([
      {
        id: 'ADO_OFFLINE:7',
        code: 'ADO_OFFLINE',
        severity: 'warn',
        message: 'offline',
        action: 'retry',
        workItemId: 7,
      },
      {
        id: 'FOCUS_CHECKPOINT_FAILED',
        code: 'FOCUS_CHECKPOINT_FAILED',
        severity: 'warn',
        message: 'checkpoint failed',
        action: 'none',
      },
      {
        id: 'STORE_READ_ONLY',
        code: 'STORE_READ_ONLY',
        severity: 'warn',
        message: 'O armazenamento local está em modo somente leitura.',
        action: 'none',
      },
    ]);

    collector.push([{ ...ADO_WARNING, message: 'offline again' }]);
    expect(collector.list()).toHaveLength(3);
    expect(collector.list().find((warning) => warning.code === 'ADO_OFFLINE')?.message).toBe(
      'offline again',
    );
  });

  it('caps the list and clears it', () => {
    const collector = new WarningCollector(2);
    collector.push([
      { ...FOCUS_WARNING, code: 'A' },
      { ...FOCUS_WARNING, code: 'B' },
      { ...FOCUS_WARNING, code: 'C' },
    ]);

    expect(collector.list().map((warning) => warning.code)).toEqual(['B', 'C']);
    collector.clear();
    expect(collector.list()).toEqual([]);
  });

  it('uses a generic message for other store warnings', () => {
    const collector = new WarningCollector();
    collector.push([{ ...STORE_WARNING, code: 'STORE_OUTBOX_PENDING' }]);
    expect(collector.list()[0]?.message).toBe('Há sessões pendentes de gravação.');

    collector.push([{ ...STORE_WARNING, code: 'STORE_OTHER' }]);
    expect(collector.list().find((warning) => warning.code === 'STORE_OTHER')?.message).toBe(
      'Aviso do armazenamento local.',
    );
  });

  it('does not add a colon to warnings without a work item', () => {
    const collector = new WarningCollector();
    collector.push([
      {
        code: 'ADO_MISSING_SECRET',
        severity: 'error',
        message: 'sem PAT',
        action: 'reconnect',
      },
    ]);

    expect(collector.list()[0]).toMatchObject({
      id: 'ADO_MISSING_SECRET',
      code: 'ADO_MISSING_SECRET',
      action: 'reconnect',
    });
  });
});
