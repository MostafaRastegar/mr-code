import { describe, expect, it } from 'vitest';
import {
  applyUserKeybindings,
  filterCommandsByQuery,
  hasUserEntriesForCommand,
  removeBindingFromUserEntries,
  replaceBindingInUserEntries,
  resetCommandFromUserEntries,
  type KeybindingInfo,
  type UserKeybindingEntry,
} from './keybinding-editor';

const platform = 'linux';

function binding(overrides: Partial<KeybindingInfo> = {}): KeybindingInfo {
  return {
    command: 'file.save',
    key: 'Ctrl+S',
    when: 'activeEditor',
    owner: '__builtin__',
    ...overrides,
  };
}

describe('applyUserKeybindings', () => {
  it('adds user bindings with __user__ owner', () => {
    const result = applyUserKeybindings(
      [binding()],
      [{ key: 'Ctrl+Alt+S', command: 'file.save', when: 'activeEditor' }],
      platform
    );
    expect(result).toHaveLength(2);
    expect(result[1]).toMatchObject({
      command: 'file.save',
      key: 'Ctrl+Alt+S',
      owner: '__user__',
    });
  });

  it('replaces an existing binding with the same key, command and when', () => {
    const result = applyUserKeybindings(
      [binding({ owner: '__builtin__' })],
      [{ key: 'Ctrl+S', command: 'file.save', when: 'activeEditor' }],
      platform
    );
    expect(result).toHaveLength(1);
    expect(result[0].owner).toBe('__user__');
  });

  it('removes bindings via negative entries matching key and when', () => {
    const result = applyUserKeybindings(
      [
        binding({ command: 'file.save', key: 'Ctrl+S', when: 'activeEditor' }),
        binding({ command: 'file.save', key: 'Ctrl+S', when: undefined }),
        binding({ command: 'file.close', key: 'Ctrl+S', when: 'activeEditor' }),
      ],
      [{ key: 'Ctrl+S', command: '-file.save', when: 'activeEditor' }],
      platform
    );
    expect(result.map((item) => `${item.command}:${item.when ?? ''}`)).toEqual([
      'file.save:',
      'file.close:activeEditor',
    ]);
  });

  it('removes all when variants when a negative entry has no when', () => {
    const result = applyUserKeybindings(
      [
        binding({ command: 'file.save', key: 'Ctrl+S', when: 'activeEditor' }),
        binding({ command: 'file.save', key: 'Ctrl+S', when: undefined }),
      ],
      [{ key: 'Ctrl+S', command: '-file.save' }],
      platform
    );
    expect(result).toHaveLength(0);
  });
});

describe('user entry editing', () => {
  it('removes the user positive entry for user bindings', () => {
    const entries: UserKeybindingEntry[] = [
      { key: 'Ctrl+Alt+S', command: 'file.save', when: 'activeEditor' },
      { key: 'Ctrl+S', command: '-file.save', when: 'activeEditor' },
    ];
    const result = removeBindingFromUserEntries(
      entries,
      { key: 'Ctrl+Alt+S', command: 'file.save', when: 'activeEditor', owner: '__user__' },
      platform
    );
    expect(result).toEqual([
      { key: 'Ctrl+S', command: '-file.save', when: 'activeEditor' },
    ]);
  });

  it('adds a negative entry when removing a default binding', () => {
    const result = removeBindingFromUserEntries(
      [],
      { key: 'F2', command: 'renameFile', when: 'filesExplorerFocus', owner: '__builtin__' },
      platform
    );
    expect(result).toEqual([
      { key: 'F2', command: '-renameFile', when: 'filesExplorerFocus' },
    ]);
    expect(
      removeBindingFromUserEntries(
        result,
        { key: 'F2', command: 'renameFile', when: 'filesExplorerFocus', owner: '__builtin__' },
        platform
      )
    ).toHaveLength(1);
  });

  it('changes a default binding by disabling the old binding and adding the user binding after it', () => {
    const result = replaceBindingInUserEntries(
      [],
      {
        command: 'renameFile',
        key: 'Ctrl+Shift+R',
        when: 'filesExplorerFocus',
        previous: {
          key: 'F2',
          command: 'renameFile',
          when: 'filesExplorerFocus',
          owner: '__builtin__',
        },
      },
      platform
    );
    expect(result).toEqual([
      { key: 'F2', command: '-renameFile', when: 'filesExplorerFocus' },
      { key: 'Ctrl+Shift+R', command: 'renameFile', when: 'filesExplorerFocus' },
    ]);
  });

  it('orders same-key when changes as negative then positive', () => {
    const result = replaceBindingInUserEntries(
      [],
      {
        command: 'file.save',
        key: 'Ctrl+S',
        when: 'editorTextFocus',
        previous: {
          key: 'Ctrl+S',
          command: 'file.save',
          when: undefined,
          owner: '__builtin__',
        },
      },
      platform
    );
    expect(result).toEqual([
      { key: 'Ctrl+S', command: '-file.save' },
      { key: 'Ctrl+S', command: 'file.save', when: 'editorTextFocus' },
    ]);
  });

  it('replaces conflicting user bindings and disables conflicting default bindings', () => {
    const entries: UserKeybindingEntry[] = [
      { key: 'Ctrl+K', command: 'user.command' },
    ];
    const result = replaceBindingInUserEntries(
      entries,
      {
        command: 'renamed.command',
        key: 'Ctrl+K',
        conflicts: [
          { key: 'Ctrl+K', command: 'user.command', owner: '__user__' },
          { key: 'Ctrl+K', command: 'default.command', when: 'activeEditor', owner: '__builtin__' },
        ],
      },
      platform
    );
    expect(result).toEqual([
      { key: 'Ctrl+K', command: '-user.command' },
      { key: 'Ctrl+K', command: '-default.command', when: 'activeEditor' },
      { key: 'Ctrl+K', command: 'renamed.command' },
    ]);
  });

  it('resets every user entry for a command including negatives and positives', () => {
    const entries: UserKeybindingEntry[] = [
      { key: 'F2', command: '-renameFile', when: 'filesExplorerFocus' },
      { key: 'Ctrl+R', command: 'renameFile' },
      { key: 'Ctrl+S', command: 'file.save' },
    ];
    expect(resetCommandFromUserEntries(entries, 'renameFile')).toEqual([
      { key: 'Ctrl+S', command: 'file.save' },
    ]);
    expect(hasUserEntriesForCommand(entries, 'renameFile')).toBe(true);
    expect(hasUserEntriesForCommand(entries, 'file.close')).toBe(false);
  });
});

describe('filterCommandsByQuery', () => {
  it('matches command metadata, keys, when clauses and source labels', () => {
    const commands = [
      { id: 'file.save', label: 'File: Save', category: 'File', owner: '__builtin__' },
      {
        id: 'renameFile',
        label: 'File: Rename',
        category: 'File',
        owner: '__builtin__',
      },
    ];
    const byCommand = new Map<string, KeybindingInfo[]>([
      [
        'file.save',
        [binding({ key: 'Ctrl+S', when: 'activeEditor', owner: '__builtin__' })],
      ],
      [
        'renameFile',
        [binding({ key: 'F2', when: 'filesExplorerFocus', owner: '__user__' })],
      ],
    ]);

    expect(filterCommandsByQuery(commands, byCommand, 'ctrl+s')).toHaveLength(1);
    expect(filterCommandsByQuery(commands, byCommand, 'user')[0].id).toBe('renameFile');
    expect(filterCommandsByQuery(commands, byCommand, 'explorer')).toHaveLength(1);
    expect(filterCommandsByQuery(commands, byCommand, 'default file save')[0].id).toBe(
      'file.save'
    );
    expect(filterCommandsByQuery(commands, byCommand, 'missing')).toHaveLength(0);
  });
});
