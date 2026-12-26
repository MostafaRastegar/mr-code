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

export function ModelsPanel({ center }: { center: AgentCenterModel }) {
  const { loadTab, activeSessionId, activeSession, loading, models, defaultModel, providers, modelSearch, setModelSearch } = center;
  return (
            <div className="opencode-section">
              <p className="opencode-note">
                Default model: {defaultModel?.name ?? defaultModel?.id ?? 'not set'} ·{' '}
                {providers.length} providers · {models.length} models
              </p>
              {activeSession && (
                <p className="opencode-note">
                  Session model: {activeSession.model?.providerID ?? '—'} /{' '}
                  {activeSession.model?.id ?? '—'}
                </p>
              )}
              <div className="opencode-inline-form">
                <input
                  className="opencode-input"
                  value={modelSearch}
                  onChange={(event) => setModelSearch(event.target.value)}
                  placeholder="Search models or providers…"
                  aria-label="Search models"
                  autoFocus
                />
                <button
                  className="opencode-btn"
                  onClick={() => {
                    void refreshCatalogs();
                    void loadTab('models');
                  }}
                >
                  <IconRefresh size={14} /> Refresh
                </button>
              </div>
              {models.length === 0 && (
                <div className="opencode-empty">
                  Models are still loading or none are configured. Add a provider in OpenCode
                  config or sign in via Integrations, then reload.
                </div>
              )}
              <div className="opencode-list">
                {models
                  .filter((model) => {
                    const query = modelSearch.trim().toLowerCase();
                    if (!query) return true;
                    const providerId =
                      textValue(model.providerID) ||
                      (textValue(model.id).includes('/')
                        ? textValue(model.id).split('/')[0]
                        : '');
                    const label = `${model.name ?? ''} ${model.modelID ?? ''} ${model.id} ${providerId}`;
                    return label.toLowerCase().includes(query);
                  })
                  .map((model) => {
                    const providerId =
                      textValue(model.providerID) ||
                      (textValue(model.id).includes('/')
                        ? textValue(model.id).split('/')[0]
                        : '');
                    const modelId = textValue(model.modelID) || textValue(model.id);
                    const selected =
                      activeSession?.model?.providerID === providerId &&
                      activeSession?.model?.id === modelId;
                    return (
                      <div className="opencode-row" key={`${providerId}:${modelId}`}>
                        <div className="opencode-row-main">
                          <strong>{model.name ?? modelId}</strong>
                          <span>
                            {providerId || 'provider'} · {modelId}
                            {model.limit?.context ? ` · ${model.limit.context} context` : ''}
                          </span>
                        </div>
                        {selected && (
                          <span className="opencode-badge">
                            <IconCheck size={12} /> Active
                          </span>
                        )}
                        <button
                          className="opencode-btn"
                          disabled={selected || !providerId || !modelId}
                          onClick={async () => {
                            const ref = { providerID: providerId, id: modelId };
                            if (activeSessionId) {
                              await setSelectedModel(ref);
                            } else {
                              await createSession(undefined, { model: ref });
                            }
                          }}
                        >
                          {activeSessionId ? 'Use' : 'New session'}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
  );
}
