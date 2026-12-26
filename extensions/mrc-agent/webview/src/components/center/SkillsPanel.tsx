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

export function SkillsPanel({ center }: { center: AgentCenterModel }) {
  const { skillRows, toggleFeature, skills, togglingFeature } = center;
  return (
            <div className="opencode-section">
              <p className="opencode-note">
                Enable or disable skills for this workspace. Changes update OpenCode config and
                reload the server.
              </p>
              <div className="opencode-list">
                {skillRows.map((skill) => {
                  const key = `skill:${skill.resource}`;
                  const pending = togglingFeature === key;
                  return (
                    <div className="opencode-row opencode-feature-row" key={skill.resource}>
                      <div className="opencode-row-main">
                        <strong>{skill.name}</strong>
                        {skill.description && <p>{skill.description}</p>}
                        {skill.path && <span>{skill.path}</span>}
                      </div>
                      <span
                        className={`opencode-state-badge state-${
                          pending ? 'warn' : skill.enabled ? 'on' : 'off'
                        }`}
                      >
                        {pending ? 'Saving…' : skill.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={skill.enabled}
                        aria-label={`${skill.enabled ? 'Disable' : 'Enable'} ${skill.name}`}
                        className={`opencode-switch${skill.enabled ? ' on' : ''}`}
                        disabled={togglingFeature !== null}
                        onClick={() => void toggleFeature('skill', skill.resource, !skill.enabled)}
                      >
                        <span />
                      </button>
                    </div>
                  );
                })}
                {skillRows.length === 0 && <div className="opencode-empty">No skills found.</div>}
              </div>
            </div>
  );
}
