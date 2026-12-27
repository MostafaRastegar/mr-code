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
import { ScopeToggle } from './ScopeToggle';
import type { AgentCenterModel } from './useAgentCenterData';

export function ConfigPanel({ center }: { center: AgentCenterModel }) {
  const { saveConfigDraft, reloadConfigDraft, configSource, configDraft, setConfigDraft, configDraftDirty, setConfigDraftDirty, savingConfig, togglingFeature, scope, setScope, hasWorkspace } = center;
  return (
            <div className="opencode-section">
              <ScopeToggle scope={scope} onChange={setScope} hasWorkspace={hasWorkspace} />
              <div className="opencode-config-head">
                <div className="opencode-row-main">
                  <strong>OpenCode config</strong>
                  <span>{configSource.path || 'Config file path unavailable'}</span>
                </div>
                <span
                  className={`opencode-state-badge ${
                    configDraftDirty ? 'state-warn' : 'state-on'
                  }`}
                >
                  {configDraftDirty ? 'Unsaved changes' : 'Saved'}
                </span>
              </div>
              <p className="opencode-note">
                Edit the JSONC config source directly. Saving validates the file, writes it, and
                reloads OpenCode.
              </p>
              <textarea
                className="opencode-config-editor"
                value={configDraft}
                onChange={(event) => {
                  const next = event.target.value;
                  setConfigDraft(next);
                  setConfigDraftDirty(next !== configSource.content);
                }}
                spellCheck={false}
                aria-label="OpenCode config source"
              />
              <div className="opencode-actions">
                <button
                  className="opencode-btn primary"
                  disabled={!configDraftDirty || savingConfig}
                  onClick={() => void saveConfigDraft()}
                >
                  {savingConfig ? 'Saving…' : 'Save config'}
                </button>
                <button
                  className="opencode-btn"
                  disabled={!configDraftDirty || savingConfig}
                  onClick={() => {
                    setConfigDraft(configSource.content);
                    setConfigDraftDirty(false);
                  }}
                >
                  Discard changes
                </button>
                <button
                  className="opencode-btn"
                  disabled={savingConfig || togglingFeature !== null}
                  onClick={() => void reloadConfigDraft()}
                >
                  <IconRefresh size={14} /> Reload from disk
                </button>
              </div>
            </div>
  );
}
