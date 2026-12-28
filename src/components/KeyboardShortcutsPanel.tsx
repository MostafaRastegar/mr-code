'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCode,
  IconKeyboard,
  IconPencil,
  IconPlus,
  IconRotate,
  IconSearch,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { registryCommands, systemCommands } from '../lib/contracts/commands';
import { pushEscapeLayer } from '../lib/escape-stack';
import { useStoreValue } from '../lib/hooks';
import {
  filterCommandsByQuery,
  hasUserEntriesForCommand,
  removeBindingFromUserEntries,
  replaceBindingInUserEntries,
  resetCommandFromUserEntries,
  BUILTIN_KEYBINDING_OWNER,
  USER_KEYBINDING_OWNER,
  type BindingReference,
  type CommandInfoLike,
  type KeybindingInfo,
  type UserKeybindingEntry,
} from '../lib/keybinding-editor';
import {
  isModifierOnlyEvent,
  keyboardEventToKeyString,
  normalizeKeybindingKey,
} from '../lib/keybinding-utils';
import { listen } from '../lib/tauri';
import { showConfirmPrompt } from '../stores/windowPrompt';
import { installedExtensions } from '../stores/session';
import WhenConditionEditor from './WhenConditionEditor';
import './KeyboardShortcutsPanel.css';

interface RecordingTarget {
  commandId: string;
  commandLabel: string;
  previous?: BindingReference;
  when: string;
}

interface WhenTarget {
  commandId: string;
  commandLabel: string;
  previous: BindingReference;
  when: string;
}

function displayToken(token: string, platform: string): string {
  if (platform !== 'macos') return token;
  return token
    .replace(/^Ctrl$/, '⌃')
    .replace(/^Alt$/, '⌥')
    .replace(/^Shift$/, '⇧')
    .replace(/^Cmd$/, '⌘');
}

function KeyCombo({ keys, platform }: { keys: string; platform: string }) {
  const chords = keys.trim().split(/\s+/).filter(Boolean);
  return (
    <span className="ks-key-combo">
      {chords.map((chord, chordIndex) => (
        <span key={`${chord}-${chordIndex}`} className="ks-key-chord">
          {chord.split('+').map((token, tokenIndex) => (
            <kbd key={`${token}-${tokenIndex}`} className="ks-kbd">
              {displayToken(token, platform)}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

function KeyRecorderDialog({
  commandLabel,
  platform,
  initialWhen,
  onCancel,
  onSave,
}: {
  commandLabel: string;
  platform: string;
  initialWhen: string;
  onCancel: () => void;
  onSave: (key: string, when: string) => Promise<boolean>;
}) {
  const [chords, setChords] = useState<string[]>([]);
  const [whenText, setWhenText] = useState(initialWhen);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const savingRef = useRef(saving);
  savingRef.current = saving;

  useEffect(() => {
    inputRef.current?.focus();
    const release = pushEscapeLayer(() => {
      if (!savingRef.current) onCancelRef.current();
    });
    return release;
  }, []);

  async function submit() {
    if (chords.length === 0 || saving) return;
    setSaving(true);
    const saved = await onSave(chords.join(' '), whenText.trim());
    if (!saved) setSaving(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (isModifierOnlyEvent(event)) return;
    if (
      event.key === 'Escape' &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.metaKey
    ) {
      if (!saving) onCancel();
      return;
    }
    if (
      event.key === 'Enter' &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.metaKey
    ) {
      void submit();
      return;
    }
    if (
      event.key === 'Backspace' &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.metaKey &&
      chords.length > 0
    ) {
      setChords((previous) => previous.slice(0, -1));
      return;
    }
    const keyString = keyboardEventToKeyString(event, platform);
    if (keyString) {
      setChords((previous) => [...previous, keyString]);
    }
  }

  return (
    <div
      className="ks-dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onCancel();
      }}
    >
      <div
        className="ks-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Record keybinding"
        data-keybinding-recording="true"
      >
        <div className="ks-dialog-header">
          <div>
            <h4>Change Keybinding</h4>
            <p className="ks-dialog-command">{commandLabel}</p>
          </div>
          <button
            type="button"
            className="ks-icon-btn"
            aria-label="Cancel keybinding recording"
            onClick={onCancel}
            disabled={saving}
          >
            <IconX size={15} />
          </button>
        </div>

        <div className="ks-recorder-box" onClick={() => inputRef.current?.focus()}>
          <input
            ref={inputRef}
            className="ks-recorder-input"
            value=""
            readOnly
            aria-label="Press desired key combination"
            onKeyDown={handleKeyDown}
          />
          {chords.length > 0 ? (
            <KeyCombo keys={chords.join(' ')} platform={platform} />
          ) : (
            <span className="ks-recorder-placeholder">
              Press desired key combination and then press ENTER
            </span>
          )}
        </div>
        <p className="ks-dialog-hint">
          Press one or two key combinations (chords), then ENTER to save. Backspace removes the last
          chord and ESC cancels.
        </p>

        <WhenConditionEditor
          value={whenText}
          onChange={setWhenText}
          label="When (optional)"
        />

        <div className="ks-dialog-actions">
          <button type="button" className="cancel-btn" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="save-btn"
            onClick={() => void submit()}
            disabled={chords.length === 0 || saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

function WhenDialog({
  commandLabel,
  initialWhen,
  onCancel,
  onSave,
}: {
  commandLabel: string;
  initialWhen: string;
  onCancel: () => void;
  onSave: (when: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(initialWhen);
  const [saving, setSaving] = useState(false);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const savingRef = useRef(saving);
  savingRef.current = saving;

  useEffect(() => {
    const release = pushEscapeLayer(() => {
      if (!savingRef.current) onCancelRef.current();
    });
    return release;
  }, []);

  async function submit() {
    if (saving) return;
    setSaving(true);
    const saved = await onSave(value.trim());
    if (!saved) setSaving(false);
  }

  return (
    <div
      className="ks-dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onCancel();
      }}
    >
      <div
        className="ks-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Edit when clause"
        data-keybinding-recording="true"
      >
        <div className="ks-dialog-header">
          <div>
            <h4>Edit When Clause</h4>
            <p className="ks-dialog-command">{commandLabel}</p>
          </div>
          <button
            type="button"
            className="ks-icon-btn"
            aria-label="Cancel editing when clause"
            onClick={onCancel}
            disabled={saving}
          >
            <IconX size={15} />
          </button>
        </div>
        <WhenConditionEditor value={value} onChange={setValue} autoFocus />
        <div className="ks-dialog-actions">
          <button type="button" className="cancel-btn" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="save-btn"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

function parseUserKeybindingsJson(text: string): UserKeybindingEntry[] {
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error('keybindings.json must contain a JSON array');
  }
  return parsed.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Entry ${index + 1} must be an object`);
    }
    const key = typeof item.key === 'string' ? item.key.trim() : '';
    const command = typeof item.command === 'string' ? item.command.trim() : '';
    if (!key) throw new Error(`Entry ${index + 1} is missing "key"`);
    if (!command || command === '-') throw new Error(`Entry ${index + 1} is missing "command"`);
    if (item.when !== undefined && item.when !== null && typeof item.when !== 'string') {
      throw new Error(`Entry ${index + 1} has an invalid "when" value`);
    }
    const when = typeof item.when === 'string' ? item.when.trim() : '';
    return when ? { key, command, when } : { key, command };
  });
}

export default function KeyboardShortcutsPanel() {
  const installed = useStoreValue(installedExtensions);
  const [commands, setCommands] = useState<CommandInfoLike[]>([]);
  const [bindings, setBindings] = useState<KeybindingInfo[]>([]);
  const [userEntries, setUserEntries] = useState<UserKeybindingEntry[]>([]);
  const [platform, setPlatform] = useState('linux');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'ui' | 'json'>('ui');
  const [jsonText, setJsonText] = useState('[]');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [recording, setRecording] = useState<RecordingTarget | null>(null);
  const [editingWhen, setEditingWhen] = useState<WhenTarget | null>(null);
  const mountedRef = useRef(true);

  const extensionNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const extension of Array.isArray(installed) ? installed : []) {
      map.set(extension.id, extension.name || extension.id);
    }
    return map;
  }, [installed]);

  const loadAll = useCallback(async () => {
    try {
      const [commandList, allBindings, userList, currentPlatform] = await Promise.all([
        registryCommands.getAllCommands<CommandInfoLike>(),
        registryCommands.getAllKeybindings<KeybindingInfo>(),
        registryCommands.getUserKeybindings<UserKeybindingEntry>(),
        systemCommands.getPlatform().catch(() => 'linux'),
      ]);
      if (!mountedRef.current) return;
      setCommands(Array.isArray(commandList) ? commandList : []);
      setBindings(Array.isArray(allBindings) ? allBindings : []);
      setUserEntries(Array.isArray(userList) ? userList : []);
      setPlatform(currentPlatform || 'linux');
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadAll();
    return () => {
      mountedRef.current = false;
    };
  }, [loadAll]);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unlisteners: Array<() => void> = [];
    const scheduleReload = () => {
      if (disposed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void loadAll();
      }, 100);
    };
    Promise.all([
      listen('keybinding-registered', scheduleReload),
      listen('keybindings-cleared', scheduleReload),
    ])
      .then((unlisten) => {
        if (disposed) {
          unlisten.forEach((fn) => fn());
        } else {
          unlisteners.push(...unlisten);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      unlisteners.forEach((fn) => fn());
    };
  }, [loadAll]);

  const bindingsByCommand = useMemo(() => {
    const map = new Map<string, KeybindingInfo[]>();
    for (const binding of bindings) {
      if (!binding.command || binding.command.startsWith('-')) continue;
      const list = map.get(binding.command);
      if (list) {
        list.push(binding);
      } else {
        map.set(binding.command, [binding]);
      }
    }
    return map;
  }, [bindings]);

  const allCommands = useMemo(() => {
    const seen = new Set<string>();
    const list: CommandInfoLike[] = [];
    for (const command of commands) {
      if (!command || !command.id || seen.has(command.id)) continue;
      seen.add(command.id);
      list.push(command);
    }
    for (const binding of bindings) {
      if (!binding.command || binding.command.startsWith('-') || seen.has(binding.command)) continue;
      seen.add(binding.command);
      list.push({
        id: binding.command,
        label: binding.command,
        category: null,
        owner: binding.owner,
        keybinding: null,
        when: null,
      });
    }
    for (const entry of userEntries) {
      const command = entry.command.startsWith('-') ? entry.command.slice(1) : entry.command;
      if (!command || seen.has(command)) continue;
      seen.add(command);
      list.push({
        id: command,
        label: command,
        category: null,
        owner: USER_KEYBINDING_OWNER,
        keybinding: null,
        when: null,
      });
    }
    return list.sort((left, right) => {
      const leftCategory = left.category || '';
      const rightCategory = right.category || '';
      if (leftCategory !== rightCategory) return leftCategory.localeCompare(rightCategory);
      return (left.label || left.id).localeCompare(right.label || right.id);
    });
  }, [commands, bindings, userEntries]);

  const filteredCommands = useMemo(
    () => filterCommandsByQuery(allCommands, bindingsByCommand, query),
    [allCommands, bindingsByCommand, query]
  );

  async function persistUserEntries(nextEntries: UserKeybindingEntry[]): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await registryCommands.setUserKeybindings(nextEntries);
      if (mountedRef.current) {
        setUserEntries(nextEntries);
        if (mode === 'json') setJsonText(JSON.stringify(nextEntries, null, 2));
      }
      await loadAll();
      return true;
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return false;
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  function sourceLabel(owner: string): string {
    if (owner === BUILTIN_KEYBINDING_OWNER) return 'Default';
    if (owner === USER_KEYBINDING_OWNER) return 'User';
    return extensionNames.get(owner) ?? owner ?? 'Default';
  }

  function sourceClass(owner: string): string {
    if (owner === BUILTIN_KEYBINDING_OWNER) return 'default';
    if (owner === USER_KEYBINDING_OWNER) return 'user';
    return 'extension';
  }

  function openRecorder(command: CommandInfoLike, binding?: KeybindingInfo) {
    setRecording({
      commandId: command.id,
      commandLabel: command.label || command.id,
      previous: binding
        ? {
            command: binding.command,
            key: binding.key,
            when: binding.when,
            owner: binding.owner,
          }
        : undefined,
      when: binding?.when ?? '',
    });
  }

  async function handleRecorderSave(newKey: string, newWhenInput: string): Promise<boolean> {
    const target = recording;
    if (!target) return false;
    const newWhen = newWhenInput.trim() || undefined;
    if (target.previous) {
      const sameKey =
        normalizeKeybindingKey(target.previous.key, platform) ===
        normalizeKeybindingKey(newKey, platform);
      const sameWhen = (target.previous.when || '') === (newWhen || '');
      if (sameKey && sameWhen) {
        setRecording(null);
        return true;
      }
    }

    let conflicts: BindingReference[] = [];
    try {
      const existing = await registryCommands.getKeybindingsForKey<KeybindingInfo>(newKey);
      conflicts = (Array.isArray(existing) ? existing : [])
        .filter((binding) => binding.command !== target.commandId)
        .map((binding) => ({
          command: binding.command,
          key: binding.key,
          when: binding.when,
          owner: binding.owner,
        }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }

    if (conflicts.length > 0) {
      const conflictSummary = conflicts
        .slice(0, 6)
        .map(
          (conflict) =>
            `• ${conflict.command}${conflict.when ? ` (when: ${conflict.when})` : ''}`
        )
        .join('\n');
      const more = conflicts.length > 6 ? `\n…and ${conflicts.length - 6} more` : '';
      const confirmed = await showConfirmPrompt(
        `The key ${newKey} is already bound to:\n${conflictSummary}${more}\n\nReplace ${
          conflicts.length === 1 ? 'this keybinding' : 'these keybindings'
        }?`,
        { level: 'warning', confirmLabel: 'Replace', cancelLabel: 'Cancel' }
      );
      if (!confirmed) return false;
    }

    const next = replaceBindingInUserEntries(
      userEntries,
      {
        command: target.commandId,
        key: newKey,
        when: newWhen,
        previous: target.previous,
        conflicts,
      },
      platform
    );
    const saved = await persistUserEntries(next);
    if (saved) setRecording(null);
    return saved;
  }

  async function handleWhenSave(newWhenInput: string): Promise<boolean> {
    const target = editingWhen;
    if (!target) return false;
    const newWhen = newWhenInput.trim() || undefined;
    if ((target.previous.when || '') === (newWhen || '')) {
      setEditingWhen(null);
      return true;
    }
    const next = replaceBindingInUserEntries(
      userEntries,
      {
        command: target.commandId,
        key: target.previous.key,
        when: newWhen,
        previous: target.previous,
        conflicts: [],
      },
      platform
    );
    const saved = await persistUserEntries(next);
    if (saved) setEditingWhen(null);
    return saved;
  }

  async function handleRemoveBinding(binding: KeybindingInfo) {
    const next = removeBindingFromUserEntries(userEntries, binding, platform);
    await persistUserEntries(next);
  }

  async function handleResetCommand(commandId: string) {
    const next = resetCommandFromUserEntries(userEntries, commandId);
    await persistUserEntries(next);
  }

  async function handleResetAll() {
    const confirmed = await showConfirmPrompt(
      'Reset all keyboard shortcuts to their default values?',
      { level: 'warning', confirmLabel: 'Reset All', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      await registryCommands.resetKeybindings();
      if (mountedRef.current) {
        setUserEntries([]);
        setJsonText('[]');
      }
      await loadAll();
      setJsonError(null);
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  function toggleJsonMode() {
    if (mode === 'ui') {
      setJsonText(JSON.stringify(userEntries, null, 2));
      setJsonError(null);
      setMode('json');
    } else {
      setMode('ui');
      setJsonError(null);
    }
  }

  async function handleSaveJson() {
    try {
      const entries = parseUserKeybindingsJson(jsonText);
      setJsonError(null);
      const saved = await persistUserEntries(entries);
      if (saved) setJsonText(JSON.stringify(entries, null, 2));
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="ks-panel">
      <div className="ks-toolbar">
        {mode === 'ui' ? (
          <div className="ks-search">
            <IconSearch size={15} />
            <input
              type="text"
              value={query}
              placeholder="Search keybindings by command, key or when..."
              aria-label="Search keybindings"
              onChange={(event) => setQuery(event.target.value)}
              spellCheck={false}
            />
            {query && (
              <button
                type="button"
                className="ks-clear-search"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <IconX size={13} />
              </button>
            )}
          </div>
        ) : (
          <div className="ks-json-heading">
            <IconKeyboard size={16} />
            <span>keybindings.json</span>
          </div>
        )}
        <div className="ks-toolbar-actions">
          <button
            type="button"
            className="ks-toolbar-btn"
            onClick={toggleJsonMode}
            disabled={busy}
          >
            {mode === 'ui' ? (
              <>
                <IconCode size={14} /> Open keybindings.json
              </>
            ) : (
              <>
                <IconKeyboard size={14} /> Keyboard Shortcuts Editor
              </>
            )}
          </button>
          <button
            type="button"
            className="ks-toolbar-btn"
            onClick={() => void handleResetAll()}
            disabled={busy || userEntries.length === 0}
          >
            <IconRotate size={14} /> Reset All
          </button>
        </div>
      </div>

      {error && <div className="ks-error">{error}</div>}

      {mode === 'ui' ? (
        <>
          <div className="ks-summary">
            {loading
              ? 'Loading keyboard shortcuts…'
              : `Showing ${filteredCommands.length} of ${allCommands.length} commands`}
          </div>
          <div className="ks-table-wrap">
            {filteredCommands.length === 0 && !loading ? (
              <div className="ks-empty">No commands match “{query}”.</div>
            ) : (
              <table className="ks-table">
                <thead>
                  <tr>
                    <th>Command</th>
                    <th>Keybinding</th>
                    <th>When</th>
                    <th>Source</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                {filteredCommands.map((command) => {
                  const commandBindings = bindingsByCommand.get(command.id) ?? [];
                  const rows: Array<KeybindingInfo | null> =
                    commandBindings.length > 0 ? commandBindings : [null];
                  const modified = hasUserEntriesForCommand(userEntries, command.id);
                  return (
                    <tbody key={command.id} className="ks-command-group">
                      {rows.map((binding, rowIndex) => (
                        <tr
                          key={
                            binding
                              ? `${binding.key}|${binding.when ?? ''}|${binding.owner}|${rowIndex}`
                              : 'no-binding'
                          }
                        >
                          {rowIndex === 0 && (
                            <td rowSpan={rows.length} className="ks-command-cell">
                              <div className="ks-command-main">
                                <div className="ks-command-label">
                                  {command.label || command.id}
                                </div>
                                <div className="ks-command-id">
                                  {command.id}
                                  {command.category ? ` · ${command.category}` : ''}
                                </div>
                              </div>
                              <div className="ks-command-actions">
                                <button
                                  type="button"
                                  className="ks-icon-btn"
                                  title="Add another keybinding"
                                  aria-label={`Add keybinding for ${
                                    command.label || command.id
                                  }`}
                                  onClick={() => openRecorder(command)}
                                  disabled={busy}
                                >
                                  <IconPlus size={14} />
                                </button>
                                {modified && (
                                  <button
                                    type="button"
                                    className="ks-icon-btn"
                                    title="Reset this command to defaults"
                                    aria-label={`Reset keybindings for ${
                                      command.label || command.id
                                    }`}
                                    onClick={() => void handleResetCommand(command.id)}
                                    disabled={busy}
                                  >
                                    <IconRotate size={14} />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                          <td className="ks-key-cell">
                            {binding ? (
                              <button
                                type="button"
                                className="ks-key-button"
                                title="Change keybinding"
                                onClick={() => openRecorder(command, binding)}
                                disabled={busy}
                              >
                                <KeyCombo keys={binding.key} platform={platform} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="ks-add-key"
                                onClick={() => openRecorder(command)}
                                disabled={busy}
                              >
                                <IconPlus size={12} /> Add keybinding
                              </button>
                            )}
                          </td>
                          <td className="ks-when-cell">
                            {binding?.when ? (
                              <code>{binding.when}</code>
                            ) : (
                              <span className="ks-muted">—</span>
                            )}
                          </td>
                          <td className="ks-source-cell">
                            {binding && (
                              <span
                                className={`ks-source ${sourceClass(binding.owner)}`}
                                title={binding.owner}
                              >
                                {sourceLabel(binding.owner)}
                              </span>
                            )}
                          </td>
                          <td className="ks-row-actions">
                            {binding && (
                              <>
                                <button
                                  type="button"
                                  className="ks-icon-btn"
                                  title="Change keybinding"
                                  aria-label="Change keybinding"
                                  onClick={() => openRecorder(command, binding)}
                                  disabled={busy}
                                >
                                  <IconPencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="ks-icon-btn"
                                  title="Edit when clause"
                                  aria-label="Edit when clause"
                                  onClick={() =>
                                    setEditingWhen({
                                      commandId: command.id,
                                      commandLabel: command.label || command.id,
                                      previous: {
                                        command: binding.command,
                                        key: binding.key,
                                        when: binding.when,
                                        owner: binding.owner,
                                      },
                                      when: binding.when ?? '',
                                    })
                                  }
                                  disabled={busy}
                                >
                                  <IconCode size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="ks-icon-btn danger"
                                  title="Remove keybinding"
                                  aria-label="Remove keybinding"
                                  onClick={() => void handleRemoveBinding(binding)}
                                  disabled={busy}
                                >
                                  <IconTrash size={14} />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
              </table>
            )}
          </div>
        </>
      ) : (
        <div className="ks-json-editor">
          <p className="ks-json-hint">
            Edit user keybindings in VS Code-compatible JSON format. Entries use{' '}
            <code>{'{ "key", "command", "when?" }'}</code>. Prefix a command with{' '}
            <code>-</code> to remove a default or extension binding. Changes are saved to{' '}
            <code>keybindings.json</code> in the MRCode storage directory.
          </p>
          <textarea
            className="settings-json-editor ks-json-textarea"
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            spellCheck={false}
            aria-label="Keybindings JSON"
          />
          {jsonError && <div className="settings-json-error">{jsonError}</div>}
          <div className="ks-json-actions">
            <button
              type="button"
              className="reset-btn"
              onClick={() => {
                setJsonText(JSON.stringify(userEntries, null, 2));
                setJsonError(null);
              }}
              disabled={busy}
            >
              Revert
            </button>
            <button
              type="button"
              className="save-btn"
              onClick={() => void handleSaveJson()}
              disabled={busy}
            >
              {busy ? 'Saving…' : 'Save keybindings.json'}
            </button>
          </div>
        </div>
      )}

      {recording && (
        <KeyRecorderDialog
          commandLabel={recording.commandLabel}
          platform={platform}
          initialWhen={recording.when}
          onCancel={() => setRecording(null)}
          onSave={handleRecorderSave}
        />
      )}
      {editingWhen && (
        <WhenDialog
          commandLabel={editingWhen.commandLabel}
          initialWhen={editingWhen.when}
          onCancel={() => setEditingWhen(null)}
          onSave={handleWhenSave}
        />
      )}
    </div>
  );
}
