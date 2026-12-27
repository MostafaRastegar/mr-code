'use client';
import { invoke, listen } from '../lib/tauri';

import { Suspense, lazy, useEffect, useRef, useState } from 'react';

import { IconAlertTriangle, IconBug, IconFileText, IconHistory, IconMaximize, IconMinimize, IconPlus, IconTerminal2, IconX } from '@tabler/icons-react';
import { workspaceStore } from '../stores/workspace';
import { outputChannelReveal } from '../stores/outputChannels';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import { problemCountsStore } from '../stores/problems';
import { panelStore } from '../stores/panel';
import { maximizedPaneStore } from '../stores/layout';
import { useMonacoInstance, useStoreSelector, useStoreValue } from '../lib/hooks';
import { toastStore } from '../lib/error-handler';
import './PanelArea.css';

const ProblemsPanel = lazy(() => import('./ProblemsPanel'));
const OutputPanel = lazy(() => import('./OutputPanel'));
const DebugConsole = lazy(() => import('./DebugConsole'));
const Terminal = lazy(() => import('./Terminal'));
const GitHistoryPanel = lazy(() => import('./GitHistoryPanel'));

const panels = [
  { id: 'problems', label: 'Problems', Icon: IconAlertTriangle },
  { id: 'output', label: 'Output', Icon: IconFileText },
  { id: 'debug', label: 'Debug Console', Icon: IconBug },
  { id: 'terminal', label: 'Terminal', Icon: IconTerminal2 },
  { id: 'git-history', label: 'Git History', Icon: IconHistory },
];

interface TerminalTab {
  id: string;
  name: string;
  extensionPty?: boolean;
}

export default function PanelArea({ paneId }: { paneId?: string }) {
  const activePanel = useStoreValue(panelStore);
  const maximizedPaneId = useStoreValue(maximizedPaneStore);
  const isMaximized = Boolean(paneId && maximizedPaneId === paneId);
  const setActivePanel = (panel: string) => panelStore.set(panel as any);
  const [mountedPanels, setMountedPanels] = useState<Set<string>>(() => new Set(['problems']));
  const problemCounts = useStoreValue(problemCountsStore);
  const monacoInstance = useMonacoInstance();
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const outputReveal = useStoreValue(outputChannelReveal);

  const [terminals, setTerminals] = useState<TerminalTab[]>([]);
  const [activeTerminalId, setActiveTerminalId] = useState<string | null>(null);
  const activeTerminalIdRef = useRef<string | null>(null);
  activeTerminalIdRef.current = activeTerminalId;
  const terminalInitializedRef = useRef(false);
  const creatingTerminalRef = useRef(false);

  async function createNewTerminal() {
    if (creatingTerminalRef.current) return;
    creatingTerminalRef.current = true;
    try {
      const name = `Terminal ${terminals.length + 1}`;
      const terminalId = await invoke<string>('create_terminal', {
        name,
        shell: null,
        cwd: rootPath || null,
      });

      setTerminals((prev) => [...prev, { id: terminalId, name }]);
      setActiveTerminalId(terminalId);
      setActivePanel('terminal');
    } catch (error) {
      console.error('Failed to create terminal:', error);
      toastStore.show({
        type: 'error',
        message: `Failed to create terminal: ${error instanceof Error ? error.message : String(error)}`,
        duration: 5000,
      });
    } finally {
      creatingTerminalRef.current = false;
    }
  }

  function closeTerminal(terminalId: string, extensionPty?: boolean) {
    const target = terminals.find((t) => t.id === terminalId);
    invoke(extensionPty ?? target?.extensionPty ? 'extension_terminal_close' : 'close_terminal', {
      terminalId,
    }).catch(() => {});
    const remaining = terminals.filter((t) => t.id !== terminalId);
    setTerminals(remaining);
    if (activeTerminalId === terminalId) {
      setActiveTerminalId(remaining.length > 0 ? remaining[0].id : null);
    }
  }

  function maximizePanel() {
    if (!paneId) return;
    maximizedPaneStore.set(maximizedPaneId === paneId ? null : paneId);
  }

  function closePanel() {
    dispatchWindowEvent(WindowEventName.togglePanel);
  }

  useEffect(() => {
    setMountedPanels((prev) => {
      if (prev.has(activePanel)) return prev;
      const next = new Set(prev);
      next.add(activePanel);
      return next;
    });
  }, [activePanel]);

  useEffect(() => {
    if (activePanel !== 'terminal' || terminalInitializedRef.current) return;
    terminalInitializedRef.current = true;
    void createNewTerminal();
  }, [activePanel]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    void (async () => {
      try {
        const createdUnlisten = await listen<{ id: string; name?: string; extensionPty?: boolean }>(
          'terminal-created',
          (event) => {
            const payload = event.payload;
            if (!payload?.id) return;
            terminalInitializedRef.current = true;
            setTerminals((prev) =>
              prev.some((terminal) => terminal.id === payload.id)
                ? prev
                : [
                    ...prev,
                    {
                      id: payload.id,
                      name: payload.name || 'Terminal',
                      extensionPty: Boolean(payload.extensionPty),
                    },
                  ]
            );
            setActiveTerminalId(payload.id);
            setActivePanel('terminal');
          }
        );
        if (disposed) {
          createdUnlisten();
          return;
        }
        unlisteners.push(createdUnlisten);
        const showUnlisten = await listen<{ id: string }>('terminal-show', (event) => {
          const id = event.payload?.id;
          if (!id) return;
          setActiveTerminalId(id);
          setActivePanel('terminal');
        });
        if (disposed) {
          showUnlisten();
          return;
        }
        unlisteners.push(showUnlisten);
        const hideUnlisten = await listen<{ id: string }>('terminal-hide', (event) => {
          const id = event.payload?.id;
          if (!id) return;
          if (activeTerminalIdRef.current === id) {
            dispatchWindowEvent(WindowEventName.togglePanel);
          }
        });
        if (disposed) {
          hideUnlisten();
          return;
        }
        unlisteners.push(hideUnlisten);
      } catch (error) {
        console.error('Failed to subscribe to extension terminal events:', error);
      }
    })();
    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        try {
          unlisten();
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    if (outputReveal && activePanel !== 'output') {
      setActivePanel('output');
    }
  }, [outputReveal, activePanel]);

  return (
    <div className="panel-area" role="region" aria-label="Panel">
      <div className="panel-tabs">
        {panels.map((panel) => (
          <button
            key={panel.id}
            className={`panel-tab${activePanel === panel.id ? ' active' : ''}`}
            onClick={() => setActivePanel(panel.id)}
          >
            <span className="panel-icon">
              <panel.Icon size={15} stroke={1.75} />
            </span>
            <span className="panel-label">{panel.label}</span>
            {panel.id === 'problems' &&
              (problemCounts.errors > 0 || problemCounts.warnings > 0) && (
                <span className="problem-badge">
                  {problemCounts.errors > 0 && (
                    <span className="error-count">{problemCounts.errors}</span>
                  )}
                  {problemCounts.warnings > 0 && (
                    <span className="warning-count">{problemCounts.warnings}</span>
                  )}
                </span>
              )}
          </button>
        ))}

        <div className="panel-actions">
          <button
            className="panel-action"
            title={isMaximized ? 'Restore Panel' : 'Maximize Panel'}
            aria-label={isMaximized ? 'Restore Panel' : 'Maximize Panel'}
            onClick={maximizePanel}
          >
            {isMaximized ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
          </button>
          <button className="panel-action" title="Close Panel" onClick={closePanel}>
            <IconX size={14} />
          </button>
        </div>
      </div>

      <div className="panel-content">
        <div className={`panel-view${activePanel !== 'problems' ? ' hidden' : ''}`}>
          {mountedPanels.has('problems') && (
            <Suspense fallback={null}>
              <ProblemsPanel visible={activePanel === 'problems'} editor={monacoInstance} />
            </Suspense>
          )}
        </div>
        <div className={`panel-view${activePanel !== 'output' ? ' hidden' : ''}`}>
          {mountedPanels.has('output') && (
            <Suspense fallback={null}>
              <OutputPanel visible={activePanel === 'output'} />
            </Suspense>
          )}
        </div>
        <div className={`panel-view${activePanel !== 'debug' ? ' hidden' : ''}`}>
          {mountedPanels.has('debug') && (
            <Suspense fallback={null}>
              <DebugConsole visible={activePanel === 'debug'} />
            </Suspense>
          )}
        </div>
        <div className={`panel-view${activePanel !== 'git-history' ? ' hidden' : ''}`}>
          {mountedPanels.has('git-history') && (
            <Suspense fallback={null}>
              <GitHistoryPanel />
            </Suspense>
          )}
        </div>
        <div className={`panel-view${activePanel !== 'terminal' ? ' hidden' : ''}`}>
          {mountedPanels.has('terminal') && (
            <div className="terminal-panel">
              {terminals.length > 0 && (
                <div className="terminal-tabs">
                  {terminals.map((terminal) => (
                    <div
                      key={terminal.id}
                      className={`terminal-tab${activeTerminalId === terminal.id ? ' active' : ''}`}
                      role="tab"
                      tabIndex={0}
                      onClick={() => setActiveTerminalId(terminal.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setActiveTerminalId(terminal.id);
                      }}
                    >
                      <span className="terminal-tab-name">{terminal.name}</span>
                      <button
                        className="terminal-tab-close"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTerminal(terminal.id, terminal.extensionPty);
                        }}
                        title="Close terminal"
                      >
                        <IconX size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="terminal-tab-new"
                    onClick={() => void createNewTerminal()}
                    title="New Terminal"
                  >
                    <IconPlus size={14} />
                  </button>
                </div>
              )}

              <div className="terminal-content">
                {terminals.map((terminal) => (
                  <div
                    key={terminal.id}
                    className={`terminal-instance${
                      activeTerminalId !== terminal.id ? ' hidden' : ''
                    }`}
                  >
                    <Suspense fallback={null}>
                      <Terminal
                        terminalId={terminal.id}
                        extensionPty={terminal.extensionPty}
                        visible={activePanel === 'terminal' && activeTerminalId === terminal.id}
                        onClose={() => closeTerminal(terminal.id, terminal.extensionPty)}
                      />
                    </Suspense>
                  </div>
                ))}

                {terminals.length === 0 && (
                  <div className="empty-state">
                    <p>No terminals open</p>
                    <button onClick={() => void createNewTerminal()}>Create Terminal</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
