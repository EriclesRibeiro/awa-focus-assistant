const MODIFIERS = new Set([
  'commandorcontrol',
  'control',
  'ctrl',
  'alt',
  'shift',
  'super',
  'meta',
  'command',
  'cmd',
]);

const RESERVED = new Set([
  'alt+f4',
  'commandorcontrol+alt+delete',
  'control+alt+delete',
  'super+l',
  'meta+l',
]);

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'OS']);

const KEY_ALIASES: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  '+': 'Plus',
  '-': 'Minus',
};

export const DEFAULT_ACCELERATOR = 'CommandOrControl+Alt+A';

export function validateAccelerator(accelerator: string): boolean {
  const value = accelerator.trim();
  if (value.length < 1 || value.length > 64) {
    return false;
  }

  const parts = value.split('+').map((part) => part.trim());
  if (parts.length < 2 || parts.length > 5 || parts.some((part) => part === '')) {
    return false;
  }

  const normalized = parts.map((part) => part.toLowerCase());
  if (RESERVED.has(normalized.join('+'))) {
    return false;
  }

  const modifiers = normalized.filter((part) => MODIFIERS.has(part));
  const keys = normalized.filter((part) => !MODIFIERS.has(part));

  return modifiers.length >= 1 && keys.length === 1 && (keys[0]?.length ?? 0) <= 32;
}

export function isModifierKey(key: string): boolean {
  return MODIFIER_KEYS.has(key);
}

export interface KeyboardLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export function acceleratorFromEvent(event: KeyboardLike): string | null {
  if (isModifierKey(event.key)) {
    return null;
  }

  const parts: string[] = [];
  if (event.ctrlKey) {
    parts.push('CommandOrControl');
  }
  if (event.altKey) {
    parts.push('Alt');
  }
  if (event.shiftKey) {
    parts.push('Shift');
  }
  if (event.metaKey) {
    parts.push('Super');
  }
  parts.push(normalizeKey(event.key));

  return parts.length >= 2 ? parts.join('+') : null;
}

export function formatAccelerator(accelerator: string | null): string {
  const value = accelerator?.trim() || DEFAULT_ACCELERATOR;
  return value
    .replace(/CommandOrControl/gi, 'Ctrl')
    .replace(/Super/gi, 'Win')
    .split('+')
    .join(' + ');
}

function normalizeKey(key: string): string {
  const alias = KEY_ALIASES[key];
  if (alias) {
    return alias;
  }
  return key.length === 1 ? key.toUpperCase() : key;
}
