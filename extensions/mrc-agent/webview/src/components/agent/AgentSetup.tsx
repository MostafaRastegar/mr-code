'use client';

import { useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconPlayerPlay,
  IconRefresh,
  IconRobot,
  IconTerminal,
  IconX,
} from '@tabler/icons-react';
import { clearAgentError } from '../../lib/agent/controller';
import { request } from '../../vscode';
import { toastStore } from '../../lib/error-handler';
import {
  OPENCODE_HOME_URL,
  detectInstallPlatform,
  installCommandsForPlatform,
} from './helpers';

interface AgentSetupProps {
  error: string | null;
  clearAgentError: () => void;
  status: { state: string; binary?: string | null; version?: string | null } | null;
  detection: {
    available?: boolean;
    version?: string | null;
    binary?: string | null;
    error?: string | null;
  } | null;
  starting: boolean;
  isReady: boolean;
  ensureAgent: () => void;
  startAgent: () => void;
  openOpenCodeCenter: (tab: string) => void;
  openSettings: () => void;
}

export function AgentSetup({
  error,
  clearAgentError: onClearAgentError,
  status,
  detection,
  starting,
  isReady,
  ensureAgent,
  startAgent,
  openOpenCodeCenter,
  openSettings,
}: AgentSetupProps) {
  const [platform] = useState(() => detectInstallPlatform());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  const installOptions = installCommandsForPlatform(platform);
  const isStarting = starting || (status && status.state === 'starting');

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  async function copyCommand(id: string, command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedId(id);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      toastStore.show({ type: 'error', message: 'Could not copy command', duration: 2500 });
    }
  }

  async function runCommand(id: string, command: string) {
    setRunningId(id);
    try {
      await request('host_run_in_terminal', { command, title: 'Install OpenCode' });
      toastStore.show({
        type: 'info',
        message: 'Installation started in the terminal. Click Retry detection when it finishes.',
        duration: 4000,
      });
    } catch (runError) {
      setRunningId(null);
      toastStore.show({
        type: 'error',
        message: `Could not open terminal: ${
          runError instanceof Error ? runError.message : String(runError)
        }`,
        duration: 3500,
      });
    }
  }

  function openHomePage() {
    void request('host_open_external', { url: OPENCODE_HOME_URL }).catch(() => {});
  }

  if (isReady && !error) return null;

  return (
    <>
      {error && (
        <div className="agent-error-banner" role="alert">
          <IconAlertTriangle size={14} />
          <span>{error}</span>
          <button
            className="agent-error-close"
            onClick={onClearAgentError}
            title="Dismiss"
            aria-label="Dismiss error"
          >
            <IconX size={13} />
          </button>
        </div>
      )}

      {!isReady && (
        <div className="agent-setup">
          {isStarting ? (
            <p className="agent-setup-info">Starting OpenCode server…</p>
          ) : (
            <>
              <div className="agent-setup-icon">
                <IconRobot size={30} />
              </div>
              <h4>Connect MRC Agent</h4>
              <p className="agent-setup-info">
                MRC Agent uses a locally installed <code>opencode</code> CLI or desktop app
                (v2.6+). Follow the three steps below.
              </p>

              {detection && (
                <p className="agent-setup-meta">
                  {detection.available
                    ? `Found ${detection.version ?? 'OpenCode'} at ${detection.binary ?? 'PATH'}`
                    : detection.error ?? 'OpenCode binary was not found'}
                </p>
              )}
              {status?.binary && status?.state === 'error' && (
                <p className="agent-setup-meta">
                  {status.version ? `Version ${status.version} · ` : ''}
                  {status.binary}
                </p>
              )}

              <div className="agent-setup-guide">
                <h5>
                  <span className="agent-setup-step">1</span> Get the OpenCode binary
                </h5>
                <p>
                  MRC Agent searches PATH, npm/Bun/Homebrew/nvm installs, and the desktop app
                  automatically. If nothing is found, run one of these commands in the terminal
                  or install from the website.
                </p>
                <div className="agent-setup-install-list">
                  {installOptions.map((option) => (
                    <div className="agent-setup-install-row" key={option.id}>
                      <div className="agent-setup-install-main">
                        <strong>{option.label}</strong>
                        <code>{option.command}</code>
                      </div>
                      <div className="agent-setup-install-actions">
                        <button
                          type="button"
                          className="agent-mini-btn"
                          title="Copy command"
                          aria-label={`Copy ${option.label} command`}
                          onClick={() => void copyCommand(option.id, option.command)}
                        >
                          {copiedId === option.id ? (
                            <IconCheck size={12} />
                          ) : (
                            <IconCopy size={12} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="agent-mini-btn primary"
                          title="Run in terminal"
                          aria-label={`Run ${option.label} in terminal`}
                          disabled={runningId === option.id}
                          onClick={() => void runCommand(option.id, option.command)}
                        >
                          <IconTerminal size={12} />
                          Run
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="agent-setup-actions start">
                  <button
                    type="button"
                    className="agent-btn secondary"
                    onClick={openHomePage}
                  >
                    <IconExternalLink size={14} /> opencode.ai
                  </button>
                  <button
                    type="button"
                    className="agent-btn primary"
                    onClick={ensureAgent}
                  >
                    <IconRefresh size={14} /> Retry detection
                  </button>
                  <button
                    type="button"
                    className="agent-btn secondary"
                    onClick={openSettings}
                  >
                    Set binary path manually
                  </button>
                </div>
              </div>

              <div className="agent-setup-guide">
                <h5>
                  <span className="agent-setup-step">2</span> Sign in to a provider &amp; pick a model
                </h5>
                <p>
                  Sign in to a model provider and pick a model before sending prompts: use
                  OpenCode Center → Integrations/Models, or run{' '}
                  <code>opencode auth login</code> in a terminal.
                </p>
                <button
                  className="agent-link-btn"
                  type="button"
                  onClick={() => openOpenCodeCenter('integrations')}
                >
                  Open Integrations
                </button>
              </div>

              <div className="agent-setup-guide">
                <h5>
                  <span className="agent-setup-step">3</span> Start the server
                </h5>
                <p>
                  The server starts automatically once the binary is detected and signed in.
                  You can also start it manually after the binary is found.
                </p>
                {detection?.available && (
                  <button className="agent-link-btn" type="button" onClick={startAgent}>
                    <IconPlayerPlay size={12} /> Start server
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
