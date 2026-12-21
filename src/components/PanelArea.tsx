'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { IconAlertTriangle, IconBug, IconFileText, IconHistory, IconMaximize, IconPlus, IconTerminal2, IconX } from '@tabler/icons-react';
import ProblemsPanel from './ProblemsPanel';
import OutputPanel from './OutputPanel';
import DebugConsole from './DebugConsole';
import Terminal from './Terminal';
import GitHistoryPanel from './GitHistoryPanel';
import { workspaceStore } from '../stores/workspace';
import { outputChannelReveal } from '../stores/outputChannels';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import { problemCountsStore } from '../stores/problems';
import { useMonacoInstance, useStoreSelector, useStoreValue } from '../lib/hooks';
import './PanelArea.css';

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
}

export default function PanelArea() {
  const [activePanel, setActivePanel] = useState('terminal');
  const problemCounts = useStoreValue(problemCountsStore);
  const monacoInstance = useMonacoInstance();
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const outputReveal = useStoreValue(outputChannelReveal);

  const [terminals, setTerminals] = useState<TerminalTab[]>([]);
  const [activeTerminalId, setActiveTerminalId] = useState<string | null>(null);
  const didInitRef = useRef(false);

  async function createNewTerminal() {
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
    }
  }

  function closeTerminal(terminalId: string) {
    invoke('close_terminal', { terminalId }).catch(() => {});
    const remaining = terminals.filter((t) => t.id !== terminalId);
    setTerminals(remaining);
    if (activeTerminalId === terminalId) {
      setActiveTerminalId(remaining.length > 0 ? remaining[0].id : null);
    }
  }

  function maximizePanel() {
    dispatchWindowEvent(WindowEventName.togglePanel);
  }

  function closePanel() {
    dispatchWindowEvent(WindowEventName.togglePanel);
  }

  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void createNewTerminal();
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
          <button className="panel-action" title="Maximize Panel" onClick={maximizePanel}>
            <IconMaximize size={14} />
          </button>
          <button className="panel-action" title="Close Panel" onClick={closePanel}>
            <IconX size={14} />
          </button>
        </div>
      </div>

      <div className="panel-content">
        <div className={`panel-view${activePanel !== 'problems' ? ' hidden' : ''}`}>
          <ProblemsPanel visible={activePanel === 'problems'} editor={monacoInstance} />
        </div>
        <div className={`panel-view${activePanel !== 'output' ? ' hidden' : ''}`}>
          <OutputPanel visible={activePanel === 'output'} />
        </div>
        <div className={`panel-view${activePanel !== 'debug' ? ' hidden' : ''}`}>
          <DebugConsole visible={activePanel === 'debug'} />
        </div>
        <div className={`panel-view${activePanel !== 'git-history' ? ' hidden' : ''}`}>
          <GitHistoryPanel />
        </div>
        <div className={`panel-view${activePanel !== 'terminal' ? ' hidden' : ''}`}>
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
                        closeTerminal(terminal.id);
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
                  <Terminal
                    terminalId={terminal.id}
                    visible={activePanel === 'terminal' && activeTerminalId === terminal.id}
                    onClose={() => closeTerminal(terminal.id)}
                  />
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
        </div>
      </div>
    </div>
  );
}
