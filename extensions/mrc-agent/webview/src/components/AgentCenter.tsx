'use client';

import { useEffect } from 'react';
import { IconAlertTriangle, IconX } from '@tabler/icons-react';
import { ensureAgent } from '../lib/agent/controller';
import { TABS, type AgentCenterProps } from './center/helpers';
import { useAgentCenterData } from './center/useAgentCenterData';
import { OverviewPanel } from './center/OverviewPanel';
import { ModelsPanel } from './center/ModelsPanel';
import { AgentsPanel } from './center/AgentsPanel';
import { ProfilesPanel } from './center/ProfilesPanel';
import { CommandsPanel } from './center/CommandsPanel';
import { SkillsPanel } from './center/SkillsPanel';
import { IntegrationsPanel } from './center/IntegrationsPanel';
import { McpPanel } from './center/McpPanel';
import { PluginsPanel } from './center/PluginsPanel';
import { PermissionsPanel } from './center/PermissionsPanel';
import { ConfigPanel } from './center/ConfigPanel';
import './AgentCenter.css';

export default function AgentCenter({ visible = false, initialTab, onClose }: AgentCenterProps) {
  const center = useAgentCenterData({ visible, initialTab });
  const { tab, setTab, loading, error, status } = center;

  useEffect(() => {
    if (!visible) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [visible, onClose]);

  if (!visible) return null;

  return (
    <div className="opencode-center-overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="opencode-center" role="dialog" aria-modal="true" aria-label="OpenCode Center">
        <div className="opencode-center-header">
          <div>
            <h2>OpenCode</h2>
            <span className={`opencode-status state-${status.state}`}>
              {status.state}
              {status.version ? ` · ${status.version}` : ''}
            </span>
          </div>
          <button className="opencode-icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <IconX size={16} />
          </button>
        </div>

        <div className="opencode-center-body">
          <div className="opencode-tabs" role="tablist" aria-label="OpenCode sections">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={`opencode-tab${tab === item.id ? ' active' : ''}`}
                onClick={() => setTab(item.id)}
                role="tab"
                aria-selected={tab === item.id}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="opencode-panel">
            {status.state !== 'ready' && tab !== 'overview' && tab !== 'permissions' && (
              <div className="opencode-empty">
                Start the OpenCode server to manage this section.
                <button className="opencode-btn primary" onClick={() => void ensureAgent()}>
                  Start server
                </button>
              </div>
            )}

            {error && (
              <div className="opencode-error">
                <IconAlertTriangle size={14} /> {error}
              </div>
            )}

            {tab === 'overview' && <OverviewPanel center={center} />}
            {tab === 'models' && status.state === 'ready' && <ModelsPanel center={center} />}
            {tab === 'agents' && status.state === 'ready' && <AgentsPanel center={center} />}
            {tab === 'profiles' && status.state === 'ready' && <ProfilesPanel center={center} />}
            {tab === 'commands' && status.state === 'ready' && <CommandsPanel center={center} />}
            {tab === 'skills' && status.state === 'ready' && <SkillsPanel center={center} />}
            {tab === 'integrations' && status.state === 'ready' && <IntegrationsPanel center={center} />}
            {tab === 'mcp' && status.state === 'ready' && <McpPanel center={center} />}
            {tab === 'plugins' && status.state === 'ready' && <PluginsPanel center={center} />}
            {tab === 'permissions' && <PermissionsPanel center={center} />}
            {tab === 'config' && status.state === 'ready' && <ConfigPanel center={center} />}

            {loading && <div className="opencode-loading">Loading…</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
