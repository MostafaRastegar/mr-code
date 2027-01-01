'use client';
import { invoke, listen } from '../lib/tauri';

import { useEffect, useRef } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';


import { settingsStore } from '../lib/settings-store';
import { get } from '../lib/store';
import { WindowEventName } from '../lib/contracts/events';
import { readClipboardText, writeClipboardText } from '../lib/command-dispatcher';
import { terminalClipboardAction } from '../lib/terminal-clipboard';
import { registerTerminal } from '../lib/terminal-registry';
import '@xterm/xterm/css/xterm.css';
import './Terminal.css';

export interface TerminalProps {
  terminalId: string;
  onClose?: () => void;
  visible?: boolean;
  extensionPty?: boolean;
}

function getTerminalTheme(_theme: string): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const editorBackground = style.getPropertyValue('--editor-bg').trim() || '#1e1e1e';
  const editorForeground = style.getPropertyValue('--editor-fg').trim() || '#d4d4d4';
  const editorSelection = style.getPropertyValue('--editor-selection').trim() || '#264f78';
  return {
    background: style.getPropertyValue('--terminal-bg').trim() || editorBackground,
    foreground: style.getPropertyValue('--terminal-fg').trim() || editorForeground,
    cursor: style.getPropertyValue('--terminal-cursor').trim() || editorForeground,
    selectionBackground:
      style.getPropertyValue('--terminal-selection').trim() || editorSelection,
  };
}

export default function Terminal({
  terminalId,
  onClose,
  visible = true,
  extensionPty = false,
}: TerminalProps) {
  const terminalContainerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible && fitAddonRef.current && terminalRef.current) {
      const timeout = setTimeout(() => {
        const container = terminalContainerRef.current;
        if (!container || container.clientWidth <= 0 || container.clientHeight <= 0) return;
        try {
          fitAddonRef.current?.fit();
        } catch {
          return;
        }
        const terminal = terminalRef.current;
        if (terminal) {
          terminal.refresh(0, Math.max(0, terminal.rows - 1));
          terminal.focus();
        }
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [visible]);

  useEffect(() => {
    const containerEl = terminalContainerRef.current;
    if (!containerEl) return;

    let disposed = false;
    let terminal: XTerm | null = null;
    let fitAddon: FitAddon | null = null;
    let unlistenData: (() => void) | null = null;
    let unlistenClosed: (() => void) | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let settingsUnsubscribe: (() => void) | null = null;
    let unregisterTerminal: (() => void) | null = null;
    let fitTimeout: ReturnType<typeof setTimeout> | null = null;
    let resizeRaf: number | null = null;
    let ready = false;
    let lastCols = 0;
    let lastRows = 0;

    const fitAndResize = (notifyBackend: boolean) => {
      const container = terminalContainerRef.current;
      if (!terminal || !fitAddon || !container) return;
      if (container.clientWidth <= 0 || container.clientHeight <= 0) return;
      try {
        fitAddon.fit();
      } catch {
        return;
      }
      if (terminal.cols <= 0 || terminal.rows <= 0) return;
      if (notifyBackend && ready && (terminal.cols !== lastCols || terminal.rows !== lastRows)) {
        lastCols = terminal.cols;
        lastRows = terminal.rows;
        invoke(extensionPty ? 'extension_terminal_resize' : 'resize_terminal', {
          terminalId: terminalId,
          cols: terminal.cols,
          rows: terminal.rows,
        }).catch((err) => {
          console.error('Failed to resize terminal:', err);
        });
      }
      if (notifyBackend) {
        terminal.refresh(0, Math.max(0, terminal.rows - 1));
      }
    };

    const handleWindowResize = () => fitAndResize(true);
    const handleFullscreenChange = () => {
      window.setTimeout(() => fitAndResize(true), 60);
    };
    const handleThemeApplied = () => {
      if (terminal) terminal.options.theme = getTerminalTheme(get(settingsStore).theme.colorTheme);
    };

    (async () => {
      const [{ Terminal: XTermCtor }, { FitAddon: FitAddonCtor }, { WebLinksAddon }] =
        await Promise.all([
          import('@xterm/xterm'),
          import('@xterm/addon-fit'),
          import('@xterm/addon-web-links'),
        ]);
      if (disposed) return;

      const currentSettings = get(settingsStore);

      terminal = new XTermCtor({
        cursorBlink: true,
        fontSize: currentSettings.terminal.fontSize,
        fontFamily: currentSettings.terminal.fontFamily,
        theme: getTerminalTheme(currentSettings.theme.colorTheme),
        scrollSensitivity: currentSettings.terminal.scrollSensitivity,
        scrollback: 10000,
      });
      terminalRef.current = terminal;

      settingsUnsubscribe = settingsStore.subscribe((settings) => {
        if (!terminal) return;
        terminal.options.theme = getTerminalTheme(settings.theme.colorTheme);
        terminal.options.fontSize = settings.terminal.fontSize;
        terminal.options.fontFamily = settings.terminal.fontFamily;
        terminal.options.scrollSensitivity = settings.terminal.scrollSensitivity;
      });

      terminal.attachCustomKeyEventHandler((event) => {
        const action = terminalClipboardAction(event);
        if (!action) return true;
        event.preventDefault();
        event.stopPropagation();
        if (action === 'copy') {
          if (terminal?.hasSelection()) {
            void writeClipboardText(terminal.getSelection()).catch((err) => {
              console.error('Failed to copy terminal selection:', err);
            });
          }
          return false;
        }
        void readClipboardText()
          .then((text) => {
            if (text) terminal?.paste(text);
          })
          .catch((err) => {
            console.error('Failed to paste into terminal:', err);
          });
        return false;
      });

      // Add addons
      fitAddon = new FitAddonCtor();
      fitAddonRef.current = fitAddon;
      terminal.loadAddon(fitAddon);
      terminal.loadAddon(new WebLinksAddon());

      // Listen for data from backend BEFORE opening terminal
      // This ensures we catch any initial output
      const dataUnlisten = await listen(`terminal-data:${terminalId}`, (event: any) => {
        if (terminal && event.payload.data) {
          terminal.write(event.payload.data);
        }
      });
      if (disposed) {
        dataUnlisten();
        return;
      }
      unlistenData = dataUnlisten;

      // Open terminal in container
      terminal.open(containerEl);

      unregisterTerminal = registerTerminal({
        id: terminalId,
        getBufferLines: (maxLines) => {
          const buffer = terminal?.buffer.active;
          if (!buffer) {
            return { lines: [], totalLines: 0, truncated: false };
          }
          const totalLines = buffer.length;
          const start = Math.max(0, totalLines - maxLines);
          const lines: string[] = [];
          for (let index = start; index < totalLines; index += 1) {
            const line = buffer.getLine(index);
            lines.push(line ? line.translateToString(true) : '');
          }
          while (lines.length > 0 && lines[lines.length - 1] === '') {
            lines.pop();
          }
          return { lines, totalLines, truncated: start > 0 };
        },
        getSelection: () => terminal?.getSelection() ?? '',
        getSize: () => ({ cols: terminal?.cols ?? 0, rows: terminal?.rows ?? 0 }),
      });

      // Fit terminal to container with a small delay to ensure layout is complete
      fitTimeout = setTimeout(() => {
        fitAndResize(false);
        lastCols = terminal?.cols ?? 0;
        lastRows = terminal?.rows ?? 0;
        ready = true;
        if (extensionPty) {
          invoke('extension_terminal_ready', { terminalId }).catch(() => {});
          invoke('extension_terminal_resize', {
            terminalId,
            cols: terminal?.cols ?? 80,
            rows: terminal?.rows ?? 24,
          }).catch(() => {});
        } else {
          void (async () => {
            if (lastCols > 0 && lastRows > 0) {
              try {
                await invoke('resize_terminal', {
                  terminalId,
                  cols: lastCols,
                  rows: lastRows,
                });
              } catch (err) {
                console.error('Failed to resize terminal:', err);
              }
            }
            try {
              await invoke('terminal_ready', { terminalId });
            } catch (err) {
              console.error('Failed to signal terminal ready:', err);
            }
          })();
        }
      }, 10);

      const closedUnlisten = await listen(`terminal-closed:${terminalId}`, () => {
        onCloseRef.current?.();
      });
      if (disposed) {
        closedUnlisten();
        return;
      }
      unlistenClosed = closedUnlisten;

      // Handle user input
      terminal.onData((data) => {
        invoke(extensionPty ? 'extension_terminal_input' : 'write_to_terminal', {
          terminalId: terminalId,
          ...(extensionPty ? { data } : { data }),
        }).catch((err) => {
          console.error('Failed to write to terminal:', err);
        });
      });

      resizeObserver = new ResizeObserver(() => {
        if (resizeRaf !== null) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          fitAndResize(true);
        });
      });

      resizeObserver.observe(containerEl);
      window.addEventListener('resize', handleWindowResize);
      document.addEventListener('fullscreenchange', handleFullscreenChange);
      window.addEventListener(WindowEventName.themeApplied, handleThemeApplied);

      // Focus terminal
      terminal.focus();
    })();

    return () => {
      disposed = true;
      if (unlistenData) {
        unlistenData();
      }
      if (unlistenClosed) {
        unlistenClosed();
      }
      if (settingsUnsubscribe) {
        settingsUnsubscribe();
      }
      if (unregisterTerminal) {
        unregisterTerminal();
      }
      window.removeEventListener('resize', handleWindowResize);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener(WindowEventName.themeApplied, handleThemeApplied);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      if (fitTimeout) {
        clearTimeout(fitTimeout);
      }
      if (resizeRaf !== null) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = null;
      }
      if (terminal) {
        terminal.dispose();
      }
      terminalRef.current = null;
      fitAddonRef.current = null;
      invoke(extensionPty ? 'extension_terminal_close' : 'close_terminal', {
        terminalId,
      }).catch(() => {});
    };
  }, [terminalId, extensionPty]);

  return (
    <div className="terminal-wrapper" role="application" aria-label="Terminal">
      <div className="terminal-container" ref={terminalContainerRef}></div>
    </div>
  );
}
