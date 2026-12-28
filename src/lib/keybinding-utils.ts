import type { CommandContext } from './command-context';
import { evaluateWhenClause } from './when-clause';

export interface KeybindingLike {
  command: string;
  key: string;
  when?: string;
  owner?: string;
  platform?: string;
  args?: unknown;
}

export interface KeyboardEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const MODIFIER_ORDER = ['ctrl', 'shift', 'alt', 'cmd', 'meta'];

function normalizeChord(chord: string, platform: string): string {
  const normalized = chord
    .toLowerCase()
    .replace(/command/g, 'cmd')
    .replace(/control/g, 'ctrl')
    .replace(/option/g, 'alt')
    .replace(/meta/g, platform === 'macos' ? 'cmd' : 'meta');
  const tokens = normalized.split('+');
  const modifiers: string[] = [];
  const rest: string[] = [];
  for (const token of tokens) {
    if (MODIFIER_ORDER.includes(token)) {
      modifiers.push(token);
    } else {
      rest.push(token);
    }
  }
  modifiers.sort((left, right) => MODIFIER_ORDER.indexOf(left) - MODIFIER_ORDER.indexOf(right));
  return [...modifiers, ...rest].join('+');
}

export function normalizeKeybindingKey(key: string, platform: string): string {
  return key
    .trim()
    .split(/\s+/)
    .filter((chord) => chord.length > 0)
    .map((chord) => normalizeChord(chord, platform))
    .join(' ');
}

function keyFromKeyboardEvent(event: KeyboardEventLike): string | null {
  const code = event.code;
  if (code === 'Tab') {
    return 'Tab';
  }
  if (code.startsWith('Key')) {
    return code.slice(3);
  }
  if (code.startsWith('Digit')) {
    return code.slice(5);
  }
  const codeMap: Record<string, string> = {
    Backslash: '\\',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Space: 'Space',
  };
  if (codeMap[code]) {
    return codeMap[code];
  }
  return normalizeEventKey(event.key);
}

function normalizeEventKey(key: string): string | null {
  const keyMap: Record<string, string> = {
    ' ': 'Space',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Escape: 'Escape',
    Enter: 'Enter',
    Tab: 'Tab',
    ISO_Left_Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
  };

  if (keyMap[key]) {
    return keyMap[key];
  }

  if (key.startsWith('F') && key.length <= 3) {
    return key;
  }

  if (key.length === 1) {
    return key.toUpperCase();
  }

  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
    return null;
  }

  return key;
}

export function keyboardEventToKeyString(
  event: KeyboardEventLike,
  platform: string
): string | null {
  const key = keyFromKeyboardEvent(event);
  if (!key) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey) {
    parts.push('Ctrl');
  }
  if (event.shiftKey) {
    parts.push('Shift');
  }
  if (event.altKey) {
    parts.push('Alt');
  }
  if (event.metaKey) {
    parts.push(platform === 'macos' ? 'Cmd' : 'Meta');
  }
  parts.push(key);
  return parts.join('+');
}

export function isModifierOnlyEvent(event: KeyboardEventLike): boolean {
  return ['Control', 'Shift', 'Alt', 'Meta', 'OS'].includes(event.key);
}

export function isExtensionKeybinding(binding: KeybindingLike): boolean {
  return Boolean(binding.owner) && binding.owner !== '__builtin__' && binding.owner !== '__user__';
}

function keybindingPriority(binding: KeybindingLike): number {
  if (binding.owner === '__user__') return 2;
  if (isExtensionKeybinding(binding)) return 1;
  return 0;
}

export function selectKeybindingForContext<T extends KeybindingLike>(
  bindings: T[],
  context: CommandContext
): T | null {
  const matches = bindings
    .map((binding, index) => ({ binding, index }))
    .filter(({ binding }) => evaluateWhenClause(binding.when, context));
  if (matches.length === 0) return null;
  matches.sort((left, right) => {
    const priorityDiff = keybindingPriority(right.binding) - keybindingPriority(left.binding);
    if (priorityDiff !== 0) return priorityDiff;
    const leftWhen = left.binding.when ? 1 : 0;
    const rightWhen = right.binding.when ? 1 : 0;
    if (leftWhen !== rightWhen) return rightWhen - leftWhen;
    return right.index - left.index;
  });
  return matches[0].binding;
}
