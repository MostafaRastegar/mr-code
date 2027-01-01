'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  IconActivity,
  IconChevronDown,
  IconChevronRight,
  IconLoader2,
  IconPlayerStop,
  IconRobot,
  IconTerminal,
} from '@tabler/icons-react';
import { agentStore, type AgentSession, type AgentShellInfo } from '../../stores/agent';
import { useStoreSelector } from '../../lib/hooks';
import { agentApi } from '../../lib/agent/api';
import { killShell, openChildSession, stopChildSession } from '../../lib/agent/controller';
import { showConfirmPrompt } from '../../stores/windowPrompt';
import { shellsForSession } from '../../lib/agent/operations';

function firstCommandLine(command: string): string {
  const line = command.split(/\r?\n/).find((entry) => entry.trim().length > 0) ?? command;
  return line.trim();
}

function isChildRunning(
  session: AgentSession,
  activeSessions: Record<string, 'running'>
): boolean {
  if (activeSessions[session.id]) return true;
  const busy = session.time?.busy ?? 0;
  const idle = session.time?.idle ?? 0;
  return busy > idle;
}

function formatElapsed(started: number | undefined, now: number): string {
  if (!started) return '';
  const seconds = Math.max(0, Math.round((now - started) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function AgentOperationsPanel() {
  const allRunningShells = useStoreSelector(agentStore, (state) => state.runningShells);
  const activeSessionId = useStoreSelector(agentStore, (state) => state.activeSessionId);
  const runningShells = useMemo(
    () => shellsForSession(allRunningShells, activeSessionId),
    [allRunningShells, activeSessionId]
  );
  const childSessions = useStoreSelector(agentStore, (state) => state.childSessions);
  const activeSessions = useStoreSelector(agentStore, (state) => state.activeSessions);
  const [collapsed, setCollapsed] = useState(false);
  const [expandedShellId, setExpandedShellId] = useState<string | null>(null);
  const [shellOutputs, setShellOutputs] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (runningShells.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [runningShells.length]);

  useEffect(() => {
    if (!expandedShellId) return;
    if (!runningShells.some((shell) => shell.id === expandedShellId)) {
      setExpandedShellId(null);
    }
  }, [runningShells, expandedShellId]);

  useEffect(() => {
    if (!expandedShellId) return;
    const shellId = expandedShellId;
    let cancelled = false;
    const load = async () => {
      try {
        const response = await agentApi.getShellOutput(shellId);
        const output = response?.data?.output;
        if (!cancelled && typeof output === 'string') {
          setShellOutputs((current) => ({ ...current, [shellId]: output }));
        }
      } catch {
        // Output may not be available yet.
      }
    };
    void load();
    const timer = setInterval(() => {
      void load();
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [expandedShellId]);

  const runningChildren = childSessions.filter((session) =>
    isChildRunning(session, activeSessions)
  );

  if (runningShells.length === 0 && runningChildren.length === 0) return null;

  const handleKillShell = async (shell: AgentShellInfo) => {
    const confirmed = await showConfirmPrompt(
      `Kill running command?\n\n${firstCommandLine(shell.command)}`,
      { level: 'warning', confirmLabel: 'Kill', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;
    await killShell(shell.id);
  };

  const handleStopChild = async (session: AgentSession) => {
    const label = session.title || session.agent || session.id;
    const confirmed = await showConfirmPrompt(`Stop subagent "${label}"?`, {
      level: 'warning',
      confirmLabel: 'Stop',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;
    await stopChildSession(session.id);
  };

  const parts: string[] = [];
  if (runningShells.length > 0) {
    parts.push(`${runningShells.length} shell${runningShells.length === 1 ? '' : 's'}`);
  }
  if (runningChildren.length > 0) {
    parts.push(
      `${runningChildren.length} subagent${runningChildren.length === 1 ? '' : 's'}`
    );
  }

  return (
    <div className="agent-operations-panel" aria-label="Active operations">
      <div className="agent-operations-head">
        <button
          type="button"
          className="agent-operations-toggle"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
          <span className="agent-operations-title">
            <span className="agent-operations-dot" aria-hidden="true" />
            <IconActivity size={14} /> Operations
          </span>
          <span className="agent-operations-count">{parts.join(' · ')}</span>
        </button>
      </div>
      {!collapsed && (
        <div className="agent-operations-list">
          {runningShells.map((shell) => {
            const expanded = expandedShellId === shell.id;
            const elapsed = formatElapsed(shell.time?.started, now);
            return (
              <div className="agent-operation-item" key={shell.id}>
                <div className="agent-operation-row">
                  <button
                    type="button"
                    className="agent-operation-expand"
                    title="Toggle live output"
                    aria-expanded={expanded}
                    onClick={() => setExpandedShellId(expanded ? null : shell.id)}
                  >
                    {expanded ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                    <IconTerminal size={13} />
                  </button>
                  <code className="agent-operation-command" title={shell.command}>
                    {firstCommandLine(shell.command)}
                  </code>
                  <span className="agent-operation-status running">
                    <IconLoader2 size={11} className="forge-spin" /> shell
                    {elapsed ? ` · ${elapsed}` : ''}
                  </span>
                  <button
                    type="button"
                    className="agent-mini-btn danger"
                    title="Kill shell command"
                    onClick={() => void handleKillShell(shell)}
                  >
                    <IconPlayerStop size={12} /> Kill
                  </button>
                </div>
                {expanded && (
                  <pre className="agent-operation-output">
                    {shellOutputs[shell.id] || 'Waiting for output…'}
                  </pre>
                )}
              </div>
            );
          })}
          {runningChildren.map((session) => (
            <div className="agent-operation-row" key={session.id}>
              <IconRobot size={13} />
              <span className="agent-operation-agent">{session.agent ?? 'subagent'}</span>
              <span className="agent-operation-label" title={session.title || session.id}>
                {session.title || session.id}
              </span>
              <span className="agent-operation-status running">running</span>
              <button
                type="button"
                className="agent-mini-btn"
                onClick={() => openChildSession(session.id)}
              >
                View
              </button>
              <button
                type="button"
                className="agent-mini-btn danger"
                title="Stop subagent"
                onClick={() => void handleStopChild(session)}
              >
                <IconPlayerStop size={12} /> Stop
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
