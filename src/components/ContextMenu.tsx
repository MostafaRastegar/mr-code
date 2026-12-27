'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getCommandContext, type CommandContext } from '../lib/command-context';
import { executeCommand as dispatchCommand } from '../lib/command-dispatcher';
import { keybindingManager } from '../lib/keybinding-manager';
import { registryCommands } from '../lib/contracts/commands';
import { evaluateWhenClause } from '../lib/when-clause';
import { resolveAppIcon } from '../lib/app-icons';
import { pushEscapeLayer } from '../lib/escape-stack';
import './ContextMenu.css';

interface MenuItem {
  command: string;
  location?: string;
  when?: string;
  group?: string;
  title?: string;
  icon?: string;
  owner: string;
  alt?: string;
}

interface MenuContext {
  has_selection?: boolean;
  editor_focused?: boolean;
  explorer_focused?: boolean;
  resource_extension?: string;
  resource_path?: string;
  language_id?: string;
  in_debug_mode?: boolean;
  custom?: Record<string, any>;
}

export interface ContextMenuProps {
  visible?: boolean;
  x?: number;
  y?: number;
  location?: string;
  context?: MenuContext;
  onClose: () => void;
}

const explorerResourceCommands = new Set([
  'explorer.newFile',
  'explorer.newFolder',
  'explorer.cut',
  'explorer.copy',
  'explorer.paste',
  'explorer.duplicate',
  'file.rename',
  'file.delete',
  'copyFilePath',
  'copyRelativeFilePath',
]);

function toCommandContext(location: string, menuContext: MenuContext): CommandContext {
  const base = getCommandContext();
  const editorFocus = menuContext.editor_focused ?? base.editorFocus;
  const explorerFocus = menuContext.explorer_focused ?? location === 'explorer/context';
  const sideBarFocus =
    menuContext.explorer_focused !== undefined
      ? menuContext.explorer_focused
      : editorFocus
        ? false
        : base.sideBarFocus;
  const resourceExtname = menuContext.resource_extension
    ? menuContext.resource_extension.startsWith('.')
      ? menuContext.resource_extension
      : `.${menuContext.resource_extension}`
    : base.resourceExtname;

  return {
    ...base,
    activeEditor: base.activeEditor || editorFocus || !!menuContext.language_id,
    editorFocus,
    editorTextFocus: menuContext.editor_focused ?? base.editorTextFocus,
    editorHasSelection: menuContext.has_selection ?? base.editorHasSelection,
    explorerViewletFocus: explorerFocus,
    sideBarFocus,
    resourceExtname,
    activeEditorLangId: menuContext.language_id ?? base.activeEditorLangId,
    custom: menuContext.custom ?? base.custom,
  };
}

function groupMenuItems(items: MenuItem[]): Map<string, MenuItem[]> {
  const groups = new Map<string, MenuItem[]>();

  for (const item of items) {
    const group = item.group || 'z_other';
    if (!groups.has(group)) {
      groups.set(group, []);
    }
    groups.get(group)!.push(item);
  }

  return new Map(Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0])));
}

export default function ContextMenu({
  visible = false,
  x = 0,
  y = 0,
  location = 'editor/context',
  context = {},
  onClose,
}: ContextMenuProps) {
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({});
  const [adjustedX, setAdjustedX] = useState(x);
  const [adjustedY, setAdjustedY] = useState(y);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const commandContextRef = useRef<CommandContext>(getCommandContext());
  const wasVisibleRef = useRef(false);
  const focusedItemIndexRef = useRef(-1);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  async function loadMenuItems() {
    try {
      const items = await registryCommands.getMenuItems<MenuItem>(location);
      const visible = items.filter((item) =>
        evaluateWhenClause(item.when, commandContextRef.current)
      );
      setMenuItems(visible);
      const entries = await Promise.all(
        visible.map(async (item) => {
          try {
            return [item.command, await keybindingManager.getKeybindingForCommand(item.command)] as const;
          } catch {
            return [item.command, null] as const;
          }
        })
      );
      const next: Record<string, string> = {};
      for (const [command, key] of entries) {
        if (key) next[command] = key;
      }
      setShortcuts(next);
    } catch (error) {
      console.error('[ContextMenu] Failed to load menu items:', error);
      setMenuItems([]);
      setShortcuts({});
    }
  }

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      commandContextRef.current = toCommandContext(location, context);
      wasVisibleRef.current = true;
    }

    if (visible) {
      void loadMenuItems();
      previouslyFocusedRef.current = document.activeElement as HTMLElement;
      focusedItemIndexRef.current = -1;

      const timeout = window.setTimeout(() => {
        const menuElement = menuRef.current;
        if (!menuElement) return;

        const rect = menuElement.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        setAdjustedX(x + rect.width > viewportWidth ? viewportWidth - rect.width - 10 : x);
        setAdjustedY(y + rect.height > viewportHeight ? viewportHeight - rect.height - 10 : y);

        const firstItem = menuElement.querySelector<HTMLButtonElement>('.context-menu-item');
        if (firstItem) {
          focusedItemIndexRef.current = 0;
          firstItem.focus();
        }
      }, 0);

      return () => window.clearTimeout(timeout);
    }

    if (wasVisibleRef.current) {
      wasVisibleRef.current = false;
      if (previouslyFocusedRef.current) {
        previouslyFocusedRef.current.focus();
        previouslyFocusedRef.current = null;
      }
    }
  }, [visible, location, x, y]);

  useEffect(() => {
    if (!visible) return;
    return pushEscapeLayer(() => onCloseRef.current());
  }, [visible]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onCloseRef.current();
      }
    };

    document.addEventListener('click', handleClickOutside);
    return () => {
      document.removeEventListener('click', handleClickOutside);
    };
  }, []);

  async function executeMenuItem(item: MenuItem) {
    try {
      const args: unknown[] = context.resource_path ? [context.resource_path] : [];
      if (explorerResourceCommands.has(item.command)) {
        args.push({
          resourceType: context.custom?.explorerResourceIsDirectory ? 'directory' : 'file',
          selectedItems: context.custom?.explorerSelectedItems,
        });
      }

      await dispatchCommand(item.command, args);
      onClose();
    } catch (error) {
      console.error(`[ContextMenu] Failed to execute command ${item.command}:`, error);
    }
  }

  function getMenuItemElements(): HTMLButtonElement[] {
    if (!menuRef.current) return [];
    return Array.from(menuRef.current.querySelectorAll<HTMLButtonElement>('.context-menu-item'));
  }

  function handleMenuKeydown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = getMenuItemElements();
    if (items.length === 0) return;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        focusedItemIndexRef.current = (focusedItemIndexRef.current + 1) % items.length;
        items[focusedItemIndexRef.current]?.focus();
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        focusedItemIndexRef.current =
          (focusedItemIndexRef.current - 1 + items.length) % items.length;
        items[focusedItemIndexRef.current]?.focus();
        break;
      }
      case 'Home': {
        event.preventDefault();
        focusedItemIndexRef.current = 0;
        items[focusedItemIndexRef.current]?.focus();
        break;
      }
      case 'End': {
        event.preventDefault();
        focusedItemIndexRef.current = items.length - 1;
        items[focusedItemIndexRef.current]?.focus();
        break;
      }
    }
  }

  const groupedItems = useMemo(() => groupMenuItems(menuItems), [menuItems]);

  if (!visible) return null;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label="Context menu"
      tabIndex={-1}
      style={{ left: `${adjustedX}px`, top: `${adjustedY}px` }}
      onKeyDown={handleMenuKeydown}
    >
      {menuItems.length === 0 ? (
        <div className="context-menu-empty" role="menuitem">
          No actions available
        </div>
      ) : (
        Array.from(groupedItems.entries()).map(([_groupName, items], groupIndex) => (
          <div key={_groupName}>
            {groupIndex > 0 && <div className="context-menu-separator" role="separator"></div>}
            {items.map((item) => {
              const MenuIcon = item.icon ? resolveAppIcon(item.icon) : null;
              return (
                <button
                  key={item.command}
                  className="context-menu-item"
                  role="menuitem"
                  onClick={() => executeMenuItem(item)}
                >
                  {MenuIcon && (
                    <span className="context-menu-icon">
                      <MenuIcon size={14} />
                    </span>
                  )}
                  <span className="context-menu-label">{item.title || item.command}</span>
                  {shortcuts[item.command] && (
                    <span className="context-menu-shortcut">{shortcuts[item.command]}</span>
                  )}
                </button>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}
