import {
  IconAlertTriangle,
  IconCheck,
  IconKey,
  IconPlug,
  IconRefresh,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react';
import {
  agentApi,
} from '../../lib/agent/api';
import {
  createSession,
  ensureAgent,
  refreshCatalogs,
  runVisualCommand,
  setSelectedAgent,
  setSelectedModel,
  startAgent,
  stopAgent,
} from '../../lib/agent/controller';
import { request } from '../../vscode';
import {
  asArray,
  asRecord,
  mcpConfigSummary,
  mcpStatusDetails,
  mcpStatusLabel,
  methodType,
  pluginNameFromResource,
  pluginResource,
  pluginSourceSummary,
  pluginStatus,
  safeParseConfig,
  statusTone,
  textValue,
} from './helpers';
import type { AgentCenterModel } from './useAgentCenterData';

export function AgentsPanel({ center }: { center: AgentCenterModel }) {
  const { activeSessionId, activeSession, agents } = center;
  return (
            <div className="opencode-section">
              <div className="opencode-list">
                {agents
                  .filter((agent) => !agent.hidden)
                  .sort(
                    (a, b) =>
                      (a.mode === 'primary' ? 0 : 1) - (b.mode === 'primary' ? 0 : 1)
                  )
                  .map((agent) => (
                    <div className="opencode-row" key={agent.id}>
                      <div className="opencode-row-main">
                        <strong>{agent.name ?? agent.id}</strong>
                        <span>
                          {agent.id} · {agent.mode ?? 'agent'}
                        </span>
                        {agent.description && <p>{agent.description}</p>}
                      </div>
                      <button
                        className="opencode-btn"
                        disabled={!activeSessionId || activeSession?.agent === agent.id}
                        onClick={() => void setSelectedAgent(agent.id)}
                      >
                        {activeSession?.agent === agent.id ? 'Active' : 'Use'}
                      </button>
                    </div>
                  ))}
              </div>
            </div>
  );
}
