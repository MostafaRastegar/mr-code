import { describe, expect, it } from 'vitest';
import {
  isModifierOnlyEvent,
  keyboardEventToKeyString,
  normalizeKeybindingKey,
  selectKeybindingForContext,
} from './keybinding-utils';
import type { CommandContext } from './command-context';

function makeContext(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    activeEditor: false,
    editorFocus: false,
    editorTextFocus: false,
    editorHasSelection: false,
    editorReadonly: false,
    editorHasImplementationProvider: false,
    explorerViewletFocus: false,
    explorerViewletVisible: true,
    filesExplorerFocus: false,
    explorerResourceIsRoot: false,
    explorerResourceReadonly: false,
    inputFocus: false,
    svgeditorWebviewFocus: false,
    searchViewletFocus: false,
    scmViewletFocus: false,
    sideBarFocus: false,
    ...overrides,
  };
}

describe('normalizeKeybindingKey', () => {
  it('canonicalizes modifier order', () => {
    expect(normalizeKeybindingKey('Cmd+Shift+R', 'macos')).toBe(
      normalizeKeybindingKey('Shift+Cmd+R', 'macos')
    );
    expect(normalizeKeybindingKey('Control+Shift+F12', 'linux')).toBe(
      normalizeKeybindingKey('Shift+Ctrl+F12', 'linux')
    );
    expect(normalizeKeybindingKey('Cmd+Shift+R', 'macos')).toBe('shift+cmd+r');
  });

  it('normalizes aliases and chords', () => {
    expect(normalizeKeybindingKey('Command+Option+K', 'macos')).toBe('alt+cmd+k');
    expect(normalizeKeybindingKey('Ctrl+K Ctrl+S', 'linux')).toBe('ctrl+k ctrl+s');
    expect(normalizeKeybindingKey('Ctrl+Shift+K  Alt+S', 'linux')).toBe(
      'ctrl+shift+k alt+s'
    );
    expect(normalizeKeybindingKey('Ctrl+\\', 'linux')).toBe('ctrl+\\');
  });
});

describe('keyboardEventToKeyString', () => {
  function event(overrides: Record<string, unknown> = {}) {
    return {
      key: 'a',
      code: 'KeyA',
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ...overrides,
    };
  }

  it('maps modifiers and key codes like the keybinding manager', () => {
    expect(
      keyboardEventToKeyString(
        event({ key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true }),
        'linux'
      )
    ).toBe('Ctrl+Shift+S');
    expect(
      keyboardEventToKeyString(
        event({ key: 's', code: 'KeyS', metaKey: true }),
        'macos'
      )
    ).toBe('Cmd+S');
    expect(
      keyboardEventToKeyString(event({ key: '\\', code: 'Backslash', ctrlKey: true }), 'linux')
    ).toBe('Ctrl+\\');
  });

  it('ignores modifier-only key presses', () => {
    expect(isModifierOnlyEvent(event({ key: 'Control', code: 'ControlLeft' }))).toBe(true);
    expect(isModifierOnlyEvent(event({ key: 'a', code: 'KeyA' }))).toBe(false);
  });
});

describe('selectKeybindingForContext', () => {
  it('prefers extension bindings over builtins for the same key', () => {
    const builtin = {
      command: 'workbench.action.splitEditor',
      key: 'Ctrl+\\',
      when: 'activeEditor',
      owner: '__builtin__',
    };
    const extension = {
      command: 'workbench.action.toggleSidebarVisibility',
      key: 'Ctrl+\\',
      owner: 'MostafaRastegar.mr-keymap',
    };
    const selected = selectKeybindingForContext(
      [builtin, extension],
      makeContext({ activeEditor: true })
    );
    expect(selected?.command).toBe('workbench.action.toggleSidebarVisibility');
  });

  it('prefers extension bindings over builtin bindings without when clauses', () => {
    const builtin = {
      command: 'workbench.action.nextEditor',
      key: 'Ctrl+PageDown',
      owner: '__builtin__',
    };
    const extension = {
      command: 'workbench.action.moveEditorToNextGroup',
      key: 'Ctrl+PageDown',
      owner: 'MostafaRastegar.mr-keymap',
    };
    const selected = selectKeybindingForContext([builtin, extension], makeContext());
    expect(selected?.command).toBe('workbench.action.moveEditorToNextGroup');
  });

  it('filters bindings by their when clause', () => {
    const explorerRename = {
      command: 'renameFile',
      key: '\\',
      when: 'explorerViewletVisible && filesExplorerFocus && !inputFocus',
      owner: 'MostafaRastegar.mr-keymap',
    };
    expect(selectKeybindingForContext([explorerRename], makeContext())).toBeNull();
    expect(
      selectKeybindingForContext(
        [explorerRename],
        makeContext({ explorerViewletVisible: true, filesExplorerFocus: true })
      )?.command
    ).toBe('renameFile');
  });

  it('prefers the later extension binding when both match', () => {
    const first = { command: 'first', key: 'Ctrl+K', owner: 'ext.a' };
    const second = { command: 'second', key: 'Ctrl+K', owner: 'ext.b' };
    expect(selectKeybindingForContext([first, second], makeContext())?.command).toBe('second');
  });

  it('prefers contextual bindings among bindings with the same priority', () => {
    const generic = { command: 'generic', key: 'F2', owner: '__builtin__' };
    const contextual = { command: 'contextual', key: 'F2', when: 'editorTextFocus', owner: '__builtin__' };
    expect(
      selectKeybindingForContext([generic, contextual], makeContext({ editorTextFocus: true }))
        ?.command
    ).toBe('contextual');
  });

  it('prefers user bindings over extension and builtin bindings', () => {
    const builtin = { command: 'builtin', key: 'Ctrl+K', owner: '__builtin__' };
    const extension = { command: 'extension', key: 'Ctrl+K', owner: 'ext.a' };
    const user = { command: 'user', key: 'Ctrl+K', owner: '__user__' };
    expect(
      selectKeybindingForContext([user, extension, builtin], makeContext())?.command
    ).toBe('user');
    expect(
      selectKeybindingForContext([builtin, extension, user], makeContext())?.command
    ).toBe('user');
  });
});
