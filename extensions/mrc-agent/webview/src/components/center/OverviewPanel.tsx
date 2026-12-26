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

export function OverviewPanel({ center }: { center: AgentCenterModel }) {
  const { loadTab, status, detection, logs, error, configEntries } = center;
  return (
            <div className="opencode-section">
              <div className="opencode-stats">
                <div>
                  <span>Status</span>
                  <strong>{status.state}</strong>
                </div>
                <div>
                  <span>Version</span>
                  <strong>{status.version ?? '—'}</strong>
                </div>
                <div>
                  <span>Binary</span>
                  <strong>{status.binary ?? '—'}</strong>
                </div>
                <div>
                  <span>Workspace</span>
                  <strong>{status.workspace ?? '—'}</strong>
                </div>
                <div>
                  <span>Port</span>
                  <strong>{status.port ?? '—'}</strong>
                </div>
                <div>
                  <span>Detection</span>
                  <strong>
                    {detection
                      ? detection.available
                        ? detection.version ?? 'Available'
                        : detection.error ?? 'Unavailable'
                      : '—'}
                  </strong>
                </div>
              </div>
              <div className="opencode-actions">
                <button className="opencode-btn primary" onClick={() => void startAgent()}>
                  Restart server
                </button>
                <button className="opencode-btn" onClick={() => void stopAgent()}>
                  Stop server
                </button>
                <button className="opencode-btn" onClick={() => void ensureAgent()}>
                  <IconRefresh size={14} /> Refresh
                </button>
                <button
                  className="opencode-btn"
                  onClick={() => void request('host_reload_window').catch(() => {})}
                >
                  <IconRefresh size={14} /> Reload window
                </button>
                <button
                  className="opencode-btn"
                  disabled={status.state !== 'ready'}
                  onClick={async () => {
                    await agentApi.reloadConfig();
                    void refreshCatalogs();
                    await loadTab('overview');
                  }}
                >
                  <IconSettings size={14} /> Reload config
                </button>
              </div>
              <h4>Server logs</h4>
              <pre className="opencode-pre">{logs.slice(-200).join('\n') || 'No logs yet.'}</pre>
              <h4>Configuration sources</h4>
              {configEntries.length > 0 ? (
                <div className="opencode-list">
                  {configEntries.map((entry, index) => {
                    const record = asRecord(entry);
                    const type = textValue(record.type, 'source');
                    const path =
                      textValue(record.path) || textValue(record.directory) || textValue(record.name);
                    const label =
                      type === 'document'
                        ? 'Config file'
                        : type === 'directory'
                          ? 'Config directory'
                          : type;
                    return (
                      <div className="opencode-row" key={`${path || type}:${index}`}>
                        <div className="opencode-row-main">
                          <strong>{label}</strong>
                          <span>{path || 'Configured source'}</span>
                        </div>
                        {record.exists === false && (
                          <span className="opencode-state-badge state-off">Missing</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="opencode-empty">No configuration entries returned.</div>
              )}
            </div>
  );
}
