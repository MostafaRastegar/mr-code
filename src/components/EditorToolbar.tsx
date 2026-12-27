'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCommandContext } from '../lib/command-context';
import { executeCommand } from '../lib/command-dispatcher';
import { registryCommands } from '../lib/contracts/commands';
import { resolveAppIcon } from '../lib/app-icons';
import { keybindingManager } from '../lib/keybinding-manager';
import { listen, type UnlistenFn } from '../lib/tauri';
import { installedExtensions } from '../stores/session';
import { useStoreValue } from '../lib/hooks';
import { evaluateWhenClause } from '../lib/when-clause';
import './EditorToolbar.css';

interface EditorMenuItem {
  command: string;
  location?: string;
  when?: string;
  group?: string;
  title?: string;
  icon?: string;
  owner: string;
}

export interface EditorToolbarProps {
  languageId?: string;
  resourcePath?: string;
}

function groupKey(item: EditorMenuItem): string {
  return (item.group || 'z_other').split('@')[0];
}

export default function EditorToolbar({ languageId, resourcePath }: EditorToolbarProps) {
  const [items, setItems] = useState<EditorMenuItem[]>([]);
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({});
  const [pendingCommand, setPendingCommand] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{
    key: string;
    label: string;
    shortcut?: string;
    left: number;
    top: number;
  } | null>(null);
  const extensions = useStoreValue(installedExtensions);

  const reload = useCallback(async () => {
    try {
      setItems(await registryCommands.getMenuItems<EditorMenuItem>('editor/title'));
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, extensions]);

  useEffect(() => {
    let cancelled = false;
    const commands = Array.from(new Set(items.map((item) => item.command)));
    if (commands.length === 0) {
      setShortcuts({});
      return;
    }
    void Promise.all(
      commands.map(async (command) => {
        try {
          const key = await keybindingManager.getKeybindingForCommand(command);
          return [command, key] as const;
        } catch {
          return [command, null] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [command, key] of entries) {
        if (key) next[command] = key;
      }
      setShortcuts(next);
    });
    return () => {
      cancelled = true;
    };
  }, [items]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    void Promise.all([
      listen('menu-item-registered', () => {
        if (!disposed) void reload();
      }),
      listen('menu-items-cleared', () => {
        if (!disposed) void reload();
      }),
    ])
      .then((handles) => {
        if (disposed) handles.forEach((handle) => handle());
        else unlisteners.push(...handles);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisteners.forEach((handle) => {
        try {
          handle();
        } catch {}
      });
    };
  }, [reload]);

  const context = useMemo(() => {
    const base = getCommandContext();
    const extension =
      resourcePath && resourcePath.includes('.')
        ? `.${resourcePath.slice(resourcePath.lastIndexOf('.') + 1)}`
        : undefined;
    return {
      ...base,
      activeEditor: true,
      activeEditorLangId: languageId,
      resourceExtname: extension,
    };
  }, [languageId, resourcePath]);

  const visibleItems = useMemo(
    () => items.filter((item) => evaluateWhenClause(item.when, context)),
    [items, context]
  );

  if (!languageId || visibleItems.length === 0) return null;

  async function runItem(item: EditorMenuItem) {
    if (pendingCommand) return;
    setPendingCommand(item.command);
    try {
      await executeCommand(item.command);
    } finally {
      setPendingCommand(null);
    }
  }

  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Editor actions">
      <div className="editor-toolbar-items">
        {visibleItems.map((item, index) => {
          const Icon = resolveAppIcon(item.icon);
          const shortcut = shortcuts[item.command];
          const label = item.title || item.command;
          const showSeparator = index > 0 && groupKey(item) !== groupKey(visibleItems[index - 1]);
          const entryKey = `${item.owner}:${item.command}`;
          const showPopover = (element: HTMLElement) => {
            const rect = element.getBoundingClientRect();
            const left = Math.max(8, Math.min(rect.left, window.innerWidth - 260));
            setHovered({
              key: entryKey,
              label,
              shortcut,
              left,
              top: rect.bottom + 6,
            });
          };
          return (
            <span className="editor-toolbar-entry" key={entryKey}>
              {showSeparator && <span className="editor-toolbar-separator" />}
              <button
                type="button"
                className="editor-toolbar-button"
                aria-label={shortcut ? `${label} (${shortcut})` : label}
                disabled={pendingCommand !== null}
                onMouseEnter={(event) => showPopover(event.currentTarget)}
                onMouseLeave={() => setHovered((current) => (current?.key === entryKey ? null : current))}
                onFocus={(event) => showPopover(event.currentTarget)}
                onBlur={() => setHovered((current) => (current?.key === entryKey ? null : current))}
                onClick={() => void runItem(item)}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            </span>
          );
        })}
      </div>
      {hovered && (
        <div
          className="editor-toolbar-popover"
          role="tooltip"
          style={{ left: `${hovered.left}px`, top: `${hovered.top}px` }}
        >
          <span className="editor-toolbar-popover-label">{hovered.label}</span>
          {hovered.shortcut && (
            <kbd className="editor-toolbar-popover-shortcut">{hovered.shortcut}</kbd>
          )}
        </div>
      )}
    </div>
  );
}
