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

export function PluginsPanel({ center }: { center: AgentCenterModel }) {
  const { pluginRows, loadTab, toggleFeature, status, builtinPluginRows, pluginUpdateTargets, setError, plugins, setPluginUpdates, togglingFeature } = center;
  return (
            <div className="opencode-section">
              <p className="opencode-note">
                Installed plugins can be enabled or disabled for this workspace. Built-in OpenCode
                plugins are always loaded.
              </p>
              <div className="opencode-actions">
                <button
                  className="opencode-btn"
                  onClick={async () => {
                    try {
                      const response = await agentApi.checkPluginUpdates();
                      setPluginUpdates(asArray<Record<string, unknown>>(response?.data));
                    } catch (checkError) {
                      setError(checkError instanceof Error ? checkError.message : String(checkError));
                    }
                  }}
                >
                  Check updates
                </button>
                <button
                  className="opencode-btn"
                  disabled={pluginUpdateTargets.length === 0}
                  onClick={async () => {
                    if (pluginUpdateTargets.length === 0) return;
                    try {
                      await agentApi.updatePlugins(pluginUpdateTargets);
                      await loadTab('plugins');
                    } catch (updateError) {
                      setError(updateError instanceof Error ? updateError.message : String(updateError));
                    }
                  }}
                >
                  Update plugins
                </button>
              </div>
              <div className="opencode-list">
                {pluginRows.map((plugin) => {
                  const key = `plugin:${plugin.resource}`;
                  const pending = togglingFeature === key;
                  return (
                    <div className="opencode-row opencode-feature-row" key={plugin.resource}>
                      <div className="opencode-row-main">
                        <strong>{plugin.name}</strong>
                        <span>{plugin.sourceSummary}</span>
                      </div>
                      <span
                        className={`opencode-state-badge state-${
                          pending ? 'warn' : statusTone(plugin.status)
                        }`}
                      >
                        {pending ? 'Saving…' : plugin.statusLabel}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={plugin.enabled}
                        aria-label={`${plugin.enabled ? 'Disable' : 'Enable'} ${plugin.name}`}
                        className={`opencode-switch${plugin.enabled ? ' on' : ''}`}
                        disabled={togglingFeature !== null}
                        onClick={() => void toggleFeature('plugin', plugin.resource, !plugin.enabled)}
                      >
                        <span />
                      </button>
                    </div>
                  );
                })}
                {pluginRows.length === 0 && (
                  <div className="opencode-empty">No installed plugins found.</div>
                )}
              </div>
              {builtinPluginRows.length > 0 && (
                <details className="opencode-card opencode-builtins">
                  <summary>Built-in plugins ({builtinPluginRows.length})</summary>
                  <p className="opencode-note">
                    Always loaded by OpenCode and cannot be disabled here.
                  </p>
                  <div className="opencode-builtin-list">
                    {builtinPluginRows.map((name) => (
                      <code key={name}>{name}</code>
                    ))}
                  </div>
                </details>
              )}
            </div>
  );
}
