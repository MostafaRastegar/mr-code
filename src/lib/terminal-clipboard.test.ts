import { describe, expect, it } from 'vitest';
import { terminalClipboardAction } from './terminal-clipboard';

function event(overrides: Record<string, unknown> = {}) {
  return {
    type: 'keydown',
    key: 'c',
    code: 'KeyC',
    ctrlKey: true,
    shiftKey: true,
    altKey: false,
    metaKey: false,
    ...overrides,
  };
}

describe('terminalClipboardAction', () => {
  it('maps Ctrl+Shift+C and Ctrl+Shift+V to clipboard actions', () => {
    expect(terminalClipboardAction(event())).toBe('copy');
    expect(terminalClipboardAction(event({ key: 'V', code: 'KeyV' }))).toBe('paste');
  });

  it('ignores other shortcuts and non-keydown events', () => {
    expect(terminalClipboardAction(event({ shiftKey: false }))).toBeNull();
    expect(terminalClipboardAction(event({ key: 'x', code: 'KeyX' }))).toBeNull();
    expect(terminalClipboardAction(event({ altKey: true }))).toBeNull();
    expect(terminalClipboardAction(event({ type: 'keyup' }))).toBeNull();
  });
});
