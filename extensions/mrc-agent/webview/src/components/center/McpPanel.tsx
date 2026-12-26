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

export function McpPanel({ center }: { center: AgentCenterModel }) {
  const { toggleFeature, status, mcpRows, mcpResourceRows, error, togglingFeature } = center;
  return (
            <div className="opencode-section">
              <p className="opencode-note">
                Enable or disable MCP servers. Connection settings still live in OpenCode config.
              </p>
              <h4>Servers</h4>
              <div className="opencode-list">
                {mcpRows.map((server) => {
                  const key = `mcp:${server.name}`;
                  const pending = togglingFeature === key;
                  return (
                    <div className="opencode-row opencode-feature-row" key={server.name}>
                      <div className="opencode-row-main">
                        <strong>{server.name}</strong>
                        {server.summary && <span>{server.summary}</span>}
                        {server.error && <p>{server.error}</p>}
                      </div>
                      <span
                        className={`opencode-state-badge state-${
                          pending ? 'warn' : statusTone(server.status)
                        }`}
                      >
                        {pending ? 'Saving…' : server.statusLabel}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={server.enabled}
                        aria-label={`${server.enabled ? 'Disable' : 'Enable'} ${server.name}`}
                        className={`opencode-switch${server.enabled ? ' on' : ''}`}
                        disabled={togglingFeature !== null}
                        onClick={() => void toggleFeature('mcp', server.name, !server.enabled)}
                      >
                        <span />
                      </button>
                    </div>
                  );
                })}
                {mcpRows.length === 0 && <div className="opencode-empty">No MCP servers.</div>}
              </div>
              <h4>Resources</h4>
              {mcpResourceRows.length > 0 ? (
                <div className="opencode-list">
                  {mcpResourceRows.map((resource) => (
                    <div className="opencode-row opencode-feature-row" key={resource.key}>
                      <div className="opencode-row-main">
                        <strong>{resource.name}</strong>
                        <span>
                          {resource.server}
                          {resource.uri ? ` · ${resource.uri}` : ''}
                        </span>
                        {resource.description && <p>{resource.description}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="opencode-empty">No MCP resources reported.</div>
              )}
            </div>
  );
}
