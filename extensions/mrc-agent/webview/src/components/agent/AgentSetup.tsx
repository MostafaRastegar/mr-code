'use client';

import { IconAlertTriangle, IconPlayerPlay, IconRefresh, IconRobot, IconX } from '@tabler/icons-react';
import { clearAgentError } from '../../lib/agent/controller';
import { toastStore } from '../../lib/error-handler';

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
  if (error) {
    return (
      <div className="agent-error-banner">
        <IconAlertTriangle size={14} />
        <span>{error}</span>
        <button className="agent-error-close" onClick={onClearAgentError} title="Dismiss">
          <IconX size={13} />
        </button>
      </div>
    );
  }

  if (!isReady) {
    return (
      <div className="agent-setup">
        {starting || (status && status.state === 'starting') ? (
          <p className="agent-setup-info">Starting OpenCode server…</p>
        ) : (
          <>
            <div className="agent-setup-icon">
              <IconRobot size={30} />
            </div>
            <h4>Connect MRC Agent</h4>
            <p className="agent-setup-info">
              MRC Agent uses a locally installed <code>opencode</code> server (v2.6+).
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
                {status.version ? `Version ${status.version} · ` : ''}{status.binary}
              </p>
            )}
            <p className="agent-setup-hint">
              Install OpenCode and make sure <code>opencode</code> is on your PATH, or set
              <code> OPENCODE_BINARY</code> or the binary path in Settings → Agent, then retry.
            </p>
            <div className="agent-setup-guide">
              <h5>Provider &amp; model setup</h5>
              <p>
                Sign in to a model provider and pick a model in OpenCode before sending prompts:
                use OpenCode Center → Integrations/Models, or run <code>opencode auth login</code>
                , then start the server.
              </p>
              <button
                className="agent-link-btn"
                type="button"
                onClick={() => openOpenCodeCenter('integrations')}
              >
                Open Integrations
              </button>
              <button className="agent-link-btn" type="button" onClick={openSettings}>
                Open Agent settings
              </button>
            </div>
            <div className="agent-setup-actions">
              <button className="agent-btn primary" onClick={ensureAgent}>
                <IconRefresh size={14} /> Retry detection
              </button>
              {detection?.available && (
                <button className="agent-btn secondary" onClick={startAgent}>
                  <IconPlayerPlay size={14} /> Start server
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  return null;
}
