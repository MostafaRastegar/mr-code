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

export function PermissionsPanel({ center }: { center: AgentCenterModel }) {
  const { editSavedPermission, removeSavedPermission, savedPermissions } = center;
  return (
            <div className="opencode-section">
              <div className="opencode-list">
                {savedPermissions.map((permission) => (
                  <div className="opencode-row" key={permission.id}>
                    <div className="opencode-row-main">
                      <strong>
                        {permission.action ?? '*'} · {permission.resource ?? '*'}
                      </strong>
                      <span>{permission.id}</span>
                    </div>
                    <button
                      className="opencode-btn"
                      onClick={() => void editSavedPermission(permission)}
                    >
                      Edit
                    </button>
                    <button
                      className="opencode-icon-btn danger"
                      title="Delete permission"
                      onClick={() => void removeSavedPermission(permission)}
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                ))}
                {savedPermissions.length === 0 && (
                  <div className="opencode-empty">No saved permissions.</div>
                )}
              </div>
            </div>
  );
}
