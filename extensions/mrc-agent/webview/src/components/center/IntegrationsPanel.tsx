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

export function IntegrationsPanel({ center }: { center: AgentCenterModel }) {
  const { loadTab, connectIntegration, completeAttempt, createCredential, removeCredential, integrations, credentials, attempt, setAttempt, credentialLabel, setCredentialLabel, credentialIntegration, setCredentialIntegration, credentialValue, setCredentialValue } = center;
  return (
            <div className="opencode-section">
              {attempt && (
                <div className="opencode-card">
                  <h4>Complete connection</h4>
                  {textValue(attempt.url) && (
                    <a href={textValue(attempt.url)} target="_blank" rel="noreferrer">
                      {textValue(attempt.url)}
                    </a>
                  )}
                  {textValue(attempt.instructions) && <p>{textValue(attempt.instructions)}</p>}
                  <pre className="opencode-pre">{JSON.stringify(attempt, null, 2)}</pre>
                  <div className="opencode-actions">
                    <button className="opencode-btn primary" onClick={() => void completeAttempt()}>
                      Complete
                    </button>
                    <button className="opencode-btn" onClick={() => setAttempt(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <h4>Integrations</h4>
              <div className="opencode-list">
                {integrations.map((integration, index) => {
                  const id = textValue(integration.id) || String(index);
                  const methods = asArray<Record<string, unknown>>(integration.methods);
                  const connections = asArray<Record<string, unknown>>(integration.connections);
                  return (
                    <div className="opencode-row opencode-row-wrap" key={id}>
                      <div className="opencode-row-main">
                        <strong>{textValue(integration.name) || id}</strong>
                        <span>
                          {id} · {connections.length} connections
                        </span>
                        <div className="opencode-methods">
                          {methods.map((method, methodIndex) => (
                            <button
                              className="opencode-btn"
                              key={`${id}-${methodIndex}`}
                              onClick={() => void connectIntegration(id, method)}
                            >
                              <IconPlug size={13} />{' '}
                              {textValue(method.name) ||
                                textValue(method.label) ||
                                methodType(method)}{' '}
                              ({methodType(method)})
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {integrations.length === 0 && (
                  <div className="opencode-empty">No integrations available.</div>
                )}
              </div>
              <h4>Credentials</h4>
              <div className="opencode-inline-form">
                <input
                  className="opencode-input"
                  placeholder="Integration ID"
                  value={credentialIntegration}
                  onChange={(event) => setCredentialIntegration(event.target.value)}
                />
                <input
                  className="opencode-input"
                  placeholder="Label"
                  value={credentialLabel}
                  onChange={(event) => setCredentialLabel(event.target.value)}
                />
                <input
                  className="opencode-input"
                  placeholder="API key"
                  value={credentialValue}
                  onChange={(event) => setCredentialValue(event.target.value)}
                />
                <button className="opencode-btn primary" onClick={() => void createCredential()}>
                  <IconKey size={13} /> Add
                </button>
              </div>
              <div className="opencode-list">
                {credentials.map((credential, index) => {
                  const credentialId =
                    textValue(credential.id) || textValue(credential.credentialID) || String(index);
                  const active = Boolean(credential.active);
                  return (
                    <div className="opencode-row" key={credentialId}>
                      <div className="opencode-row-main">
                        <strong>
                          {textValue(credential.label) || textValue(credential.name) || credentialId}
                        </strong>
                        <span>
                          {textValue(credential.integrationID) || 'integration'} · {credentialId}
                          {active ? ' · active' : ''}
                        </span>
                      </div>
                      <button
                        className="opencode-btn"
                        disabled={active}
                        onClick={async () => {
                          await agentApi.activateCredential(credentialId);
                          await loadTab('integrations');
                        }}
                      >
                        Activate
                      </button>
                      <button
                        className="opencode-icon-btn danger"
                        title="Delete credential"
                        onClick={() => void removeCredential(credentialId)}
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
  );
}
