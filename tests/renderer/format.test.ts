import { describe, expect, it } from 'vitest';
import {
  acceleratorFromEvent,
  formatAccelerator,
  isModifierKey,
  validateAccelerator,
} from '@renderer/shared/format/accelerator';
import { newCommandId } from '@renderer/shared/format/command-id';
import { formatDuration } from '@renderer/shared/format/duration';
import { messageFor, messageForCode } from '@renderer/shared/format/errors';
import { formatRelativeTime, platformLabel } from '@renderer/shared/format/relative-time';
import { connectionLabel, connectionTone, stateTone } from '@renderer/shared/format/state';

describe('formatDuration', () => {
  it('formats seconds, minutes and hours with tabular digits', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(999)).toBe('0:00');
    expect(formatDuration(1_000)).toBe('0:01');
    expect(formatDuration(59_000)).toBe('0:59');
    expect(formatDuration(60_000)).toBe('1:00');
    expect(formatDuration(1_920_000)).toBe('32:00');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(formatDuration(360_000_000)).toBe('100:00:00');
  });

  it('clamps invalid values to zero', () => {
    expect(formatDuration(-1)).toBe('0:00');
    expect(formatDuration(Number.NaN)).toBe('0:00');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('state helpers', () => {
  it('maps categories to tones and labels connection statuses', () => {
    expect(stateTone('Proposed')).toBe('neutral');
    expect(stateTone('InProgress')).toBe('accent');
    expect(stateTone('Resolved')).toBe('warning');
    expect(stateTone('Completed')).toBe('success');
    expect(stateTone('Removed')).toBe('danger');
    expect(stateTone('Unknown')).toBe('muted');
    expect(stateTone(undefined)).toBe('muted');

    expect(connectionLabel('connected')).toBe('Conectado');
    expect(connectionLabel('validating')).toBe('Validando');
    expect(connectionLabel('offline')).toBe('Offline');
    expect(connectionLabel('expired')).toBe('PAT expirado');
    expect(connectionLabel('forbidden')).toBe('Sem permissão');
    expect(connectionLabel('missing-secret')).toBe('Sem PAT');
    expect(connectionLabel('disconnected')).toBe('Não conectado');

    expect(connectionTone('connected')).toBe('success');
    expect(connectionTone('offline')).toBe('warning');
    expect(connectionTone('expired')).toBe('danger');
    expect(connectionTone('forbidden')).toBe('danger');
    expect(connectionTone('missing-secret')).toBe('danger');
    expect(connectionTone('disconnected')).toBe('muted');
  });
});

describe('error messages', () => {
  it('maps known codes and preserves unknown messages', () => {
    expect(messageFor({ code: 'ADO_UNAUTHORIZED', message: '', retryable: false })).toBe(
      'PAT inválido ou expirado.',
    );
    expect(messageFor({ code: 'ADO_NETWORK', message: '', retryable: true })).toBe(
      'Não foi possível falar com o Azure DevOps.',
    );
    expect(messageForCode('WINDOW_SHORTCUT_CONFLICT')).toBe('Esse atalho já está em uso.');
    expect(messageFor({ code: 'UNKNOWN', message: 'mensagem do main', retryable: false })).toBe(
      'mensagem do main',
    );
    expect(messageFor({ code: 'UNKNOWN', message: '  ', retryable: false })).toBe(
      'Ocorreu um erro. Tente novamente.',
    );
  });
});

describe('accelerator helpers', () => {
  it('validates modifiers, key and reserved shortcuts', () => {
    for (const value of ['CommandOrControl+Alt+A', 'Ctrl+Shift+F2', 'Alt+Space']) {
      expect(validateAccelerator(value)).toBe(true);
    }

    for (const value of [
      '',
      'A',
      'Ctrl+',
      'Ctrl+Alt',
      'Ctrl+Alt+A+B',
      'Alt+F4',
      'CommandOrControl+Alt+Delete',
      'Super+L',
      'Ctrl+Alt+'.padEnd(70, 'X'),
    ]) {
      expect(validateAccelerator(value)).toBe(false);
    }
  });

  it('builds accelerators from keyboard events', () => {
    expect(isModifierKey('Control')).toBe(true);
    expect(isModifierKey('a')).toBe(false);

    expect(
      acceleratorFromEvent({
        key: 'F2',
        ctrlKey: true,
        shiftKey: true,
        altKey: false,
        metaKey: false,
      }),
    ).toBe('CommandOrControl+Shift+F2');
    expect(
      acceleratorFromEvent({
        key: 'a',
        ctrlKey: false,
        shiftKey: false,
        altKey: true,
        metaKey: false,
      }),
    ).toBe('Alt+A');
    expect(
      acceleratorFromEvent({
        key: ' ',
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toBeNull();
    expect(
      acceleratorFromEvent({
        key: 'Control',
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toBeNull();
  });

  it('formats accelerators for display and creates command ids', () => {
    expect(formatAccelerator(null)).toBe('Ctrl + Alt + A');
    expect(formatAccelerator('CommandOrControl+Shift+F2')).toBe('Ctrl + Shift + F2');
    expect(formatAccelerator('Super+K')).toBe('Win + K');

    const first = newCommandId();
    const second = newCommandId();
    expect(first).toMatch(/^ui-/);
    expect(second).toMatch(/^ui-/);
    expect(first).not.toBe(second);
    expect(newCommandId('test')).toMatch(/^test-/);
  });
});

describe('relative time', () => {
  const now = Date.parse('2026-11-21T12:00:00.000Z');

  it('formats minutes, hours and days', () => {
    expect(formatRelativeTime(null, now)).toBe('nunca');
    expect(formatRelativeTime('invalid', now)).toBe('nunca');
    expect(formatRelativeTime('2026-11-21T11:59:30.000Z', now)).toBe('agora');
    expect(formatRelativeTime('2026-11-21T11:58:00.000Z', now)).toBe('há 2 min');
    expect(formatRelativeTime('2026-11-21T09:00:00.000Z', now)).toBe('há 3 h');
    expect(formatRelativeTime('2026-11-19T12:00:00.000Z', now)).toBe('há 2 d');
  });

  it('maps platform names', () => {
    expect(platformLabel('win32')).toBe('Windows');
    expect(platformLabel('darwin')).toBe('macOS');
    expect(platformLabel('linux')).toBe('linux');
  });
});
