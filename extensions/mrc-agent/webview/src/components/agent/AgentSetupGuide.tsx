'use client';

import { useEffect, useRef, useState } from 'react';
import {
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconPlayerPlay,
  IconRefresh,
} from '@tabler/icons-react';
import { request } from '../../vscode';
import { toastStore } from '../../lib/error-handler';
import {
  OPENCODE_HOME_URL,
  detectInstallPlatform,
  installCommandsForPlatform,
} from './helpers';

interface AgentSetupGuideProps {
  status: { state: string; binary?: string | null; version?: string | null } | null;
  detection: {
    available?: boolean;
    version?: string | null;
    binary?: string | null;
    error?: string | null;
  } | null;
  starting: boolean;
  binaryPath: string;
  ensureAgent: () => void;
  startAgent: () => void;
  openOpenCodeCenter: (tab: string) => void;
}

export function AgentSetupGuide({
  status,
  detection,
  starting,
  binaryPath,
  ensureAgent,
  startAgent,
  openOpenCodeCenter,
}: AgentSetupGuideProps) {
  const [platform] = useState(() => detectInstallPlatform());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [binaryInput, setBinaryInput] = useState(binaryPath);
  const [savingBinary, setSavingBinary] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const installOptions = installCommandsForPlatform(platform);

  useEffect(() => {
    setBinaryInput(binaryPath);
  }, [binaryPath]);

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

  async function submitBinary(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingBinary) return;
    setSavingBinary(true);
    try {
      await request('host_set_binary_path', { path: binaryInput.trim() });
      toastStore.show({
        type: 'success',
        message: binaryInput.trim() ? 'Binary path saved' : 'Binary path reset to auto-detect',
        duration: 2200,
      });
    } catch (saveError) {
      toastStore.show({
        type: 'error',
        message: `Could not save binary path: ${
          saveError instanceof Error ? saveError.message : String(saveError)
        }`,
        duration: 3500,
      });
    } finally {
      setSavingBinary(false);
    }
  }

  function openHomePage() {
    void request('host_open_external', { url: OPENCODE_HOME_URL }).catch(() => {});
  }

  return (
    <>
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
          automatically. If nothing is found, copy one of these commands and run it in the
          terminal, or install from the website.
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
                  {copiedId === option.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                </button>
              </div>
            </div>
          ))}
        </div>
        <form className="agent-setup-binary-form" onSubmit={(event) => void submitBinary(event)}>
          <label htmlFor="agent-setup-binary-input">Binary path</label>
          <div className="agent-setup-binary-row">
            <input
              id="agent-setup-binary-input"
              type="text"
              value={binaryInput}
              onChange={(event) => setBinaryInput(event.target.value)}
              placeholder="Auto-detect (leave empty) or /path/to/opencode"
              spellCheck={false}
            />
            <button
              type="submit"
              className="agent-btn secondary"
              disabled={savingBinary}
            >
              {savingBinary ? 'Saving…' : 'Apply'}
            </button>
          </div>
          <span className="agent-setup-binary-hint">
            Sets <code>mrc-agent.binaryPath</code> directly. Leave empty to restore auto-detection.
          </span>
        </form>
        <div className="agent-setup-actions start">
          <button type="button" className="agent-btn secondary" onClick={openHomePage}>
            <IconExternalLink size={14} /> opencode.ai
          </button>
          <button type="button" className="agent-btn primary" onClick={ensureAgent}>
            <IconRefresh size={14} /> Retry detection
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
        {!starting && detection?.available && (
          <button className="agent-link-btn" type="button" onClick={startAgent}>
            <IconPlayerPlay size={12} /> Start server
          </button>
        )}
      </div>
    </>
  );
}
