'use client';

import { IconAlertTriangle, IconRobot, IconX } from '@tabler/icons-react';
import { clearAgentError } from '../../lib/agent/controller';
import { AgentSetupGuide } from './AgentSetupGuide';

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
  const isStarting = starting || (status && status.state === 'starting');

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
              <AgentSetupGuide
                status={status}
                detection={detection}
                starting={starting}
                ensureAgent={ensureAgent}
                startAgent={startAgent}
                openOpenCodeCenter={openOpenCodeCenter}
                openSettings={openSettings}
              />
            </>
          )}
        </div>
      )}
    </>
  );
}
