'use client';
import { listen } from '../lib/tauri';

import { useEffect, useMemo, useRef, useState } from 'react';

import { getCommandContext, type CommandContext } from '../lib/command-context';
import { keybindingManager } from '../lib/keybinding-manager';
import { executeCommand as dispatchCommand } from '../lib/command-dispatcher';
import { registryCommands } from '../lib/contracts/commands';
import { evaluateWhenClause } from '../lib/when-clause';
import { focusTrap } from '../lib/focus-trap';
import './CommandPalette.css';

interface CommandInfo {
  id: string;
  label: string;
  category?: string;
  owner: string;
  keybinding?: string;
  when?: string;
}

interface Command {
  id: string;
  label: string;
  category?: string;
  keybinding?: string;
  action: () => void | Promise<void>;
}

export interface CommandPaletteProps {
  visible?: boolean;
  onClose: () => void;
}

export default function CommandPalette({ visible = false, onClose }: CommandPaletteProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [allCommands, setAllCommands] = useState<Command[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [commandContext, setCommandContext] = useState<CommandContext>(getCommandContext());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  async function loadCommands(context: CommandContext) {
    try {
      const commandInfos = await registryCommands.getAllCommands<CommandInfo>();
      const availableCommands = commandInfos.filter((cmdInfo) =>
        evaluateWhenClause(cmdInfo.when, context)
      );

      const commands = await Promise.all(
        availableCommands.map(async (cmdInfo) => {
          const keybinding = await keybindingManager.getKeybindingForCommand(cmdInfo.id);

          return {
            id: cmdInfo.id,
            label: cmdInfo.label,
            category: cmdInfo.category,
            keybinding: keybinding || undefined,
            action: async () => {
              await dispatchCommand(cmdInfo.id);
            },
          };
        })
      );

      setAllCommands(commands);
    } catch (error) {
      console.error('[CommandPalette] Failed to load commands:', error);
      setAllCommands([]);
    }
  }

  const filteredCommands = useMemo(() => {
    if (searchQuery.trim() === '') {
      return allCommands;
    }
    const query = searchQuery.toLowerCase();
    return allCommands
      .filter(
        (cmd) =>
          cmd.label.toLowerCase().includes(query) || cmd.category?.toLowerCase().includes(query)
      )
      .sort((a, b) => {
        const aLower = a.label.toLowerCase();
        const bLower = b.label.toLowerCase();
        const aStarts = aLower.startsWith(query);
        const bStarts = bLower.startsWith(query);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        return 0;
      });
  }, [allCommands, searchQuery]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [searchQuery, allCommands]);

  async function executeCommand(command: Command) {
    try {
      await command.action();
      onClose();
    } catch (error) {
      console.error('Failed to execute command:', error);
    }
  }

  useEffect(() => {
    if (!visible) return;

    const context = getCommandContext();
    setCommandContext(context);
    inputRef.current?.focus();
    void loadCommands(context);
  }, [visible]);

  useEffect(() => {
    const handleKeydown = (e: KeyboardEvent) => {
      if (!visible) return;

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((idx) => Math.min(idx + 1, filteredCommands.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((idx) => Math.max(idx - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (filteredCommands[selectedIndex]) {
            void executeCommand(filteredCommands[selectedIndex]);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [visible, filteredCommands, selectedIndex]);

  useEffect(() => {
    if (!visible) return;
    const node = overlayRef.current;
    if (!node) return;

    const trap = focusTrap(node, { onEscape: () => onCloseRef.current() });
    return () => trap.destroy();
  }, [visible]);

  useEffect(() => {
    let active = true;
    let commandRegisteredUnlisten: (() => void) | null = null;
    let commandUnregisteredUnlisten: (() => void) | null = null;

    void loadCommands(commandContext);

    void listen('command-registered', () => {
      void loadCommands(getCommandContext());
    }).then((unlisten) => {
      if (active) {
        commandRegisteredUnlisten = unlisten;
      } else {
        unlisten();
      }
    });

    void listen('command-unregistered', () => {
      void loadCommands(getCommandContext());
    }).then((unlisten) => {
      if (active) {
        commandUnregisteredUnlisten = unlisten;
      } else {
        unlisten();
      }
    });

    return () => {
      active = false;
      if (commandRegisteredUnlisten) {
        commandRegisteredUnlisten();
      }
      if (commandUnregisteredUnlisten) {
        commandUnregisteredUnlisten();
      }
    };
  }, []);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  if (!visible) return null;

  return (
    <div
      ref={overlayRef}
      className="command-palette-overlay"
      onClick={handleOverlayClick}
      role="presentation"
      tabIndex={-1}
    >
      <div
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="search-container">
          <input
            ref={inputRef}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            type="text"
            placeholder="Type a command or search..."
            className="search-input"
            aria-label="Search commands"
            aria-controls="command-palette-list"
            autoFocus
          />
        </div>

        <div
          className="commands-list"
          id="command-palette-list"
          role="listbox"
          aria-label="Available commands"
        >
          {filteredCommands.length === 0 ? (
            <div className="no-results">No commands found</div>
          ) : (
            filteredCommands.map((command, index) => (
              <button
                key={command.id}
                className={`command-item${index === selectedIndex ? ' selected' : ''}`}
                onClick={() => executeCommand(command)}
                onMouseEnter={() => setSelectedIndex(index)}
                role="option"
                aria-selected={index === selectedIndex}
              >
                <span className="command-label">{command.label}</span>
                <div className="command-meta">
                  {command.keybinding && (
                    <span className="command-keybinding">{command.keybinding}</span>
                  )}
                  {command.category && <span className="command-category">{command.category}</span>}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="command-palette-footer">
          <span className="hint">↑↓ to navigate • Enter to select • Esc to close</span>
        </div>
      </div>
    </div>
  );
}
