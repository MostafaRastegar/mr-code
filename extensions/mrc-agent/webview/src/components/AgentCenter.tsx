'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconKey,
  IconPlug,
  IconRefresh,
  IconSettings,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { agentApi, type OpenCodeAgent, type OpenCodeCommand, type OpenCodeModel, type OpenCodeSkill, type SavedPermission } from '../lib/agent/api';
import {
  createSession,
  ensureAgent,
  refreshCatalogs,
  refreshSavedPermissions,
  runVisualCommand,
  setSelectedAgent,
  setSelectedModel,
  startAgent,
  stopAgent,
} from '../lib/agent/controller';
import {
  deniedResources,
  isPolicyDenied,
  parseJsonc,
  readConfigPolicies,
  setFeatureEnabledInConfig,
  type ConfigFeatureKind,
} from '../lib/agent/jsonc';
import { agentStore } from '../stores/agent';
import { request } from '../vscode';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { outputChannels } from '../stores/outputChannels';
import { showConfirmPrompt, showLocalInputBox } from '../stores/windowPrompt';
import { toastStore } from '../lib/error-handler';
import './AgentCenter.css';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'models', label: 'Models' },
  { id: 'agents', label: 'Agents' },
  { id: 'commands', label: 'Commands' },
  { id: 'skills', label: 'Skills' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'mcp', label: 'MCP' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'config', label: 'Config' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export interface AgentCenterProps {
  visible?: boolean;
  initialTab?: string;
  onClose: () => void;
}

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function textValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function methodType(method: Record<string, unknown>): string {
  const type = textValue(method.type);
  if (type) return type;
  if (method.oauth || method.url) return 'oauth';
  if (method.key) return 'key';
  if (method.command) return 'command';
  if (method.env) return 'env';
  return 'external';
}

interface ConfigSourceState {
  path: string;
  content: string;
}

function normalizeConfigSource(value: unknown): ConfigSourceState {
  const record = asRecord(value);
  return {
    path: textValue(record.path),
    content: textValue(record.content),
  };
}

function safeParseConfig(source: string): Record<string, unknown> {
  try {
    return asRecord(parseJsonc(source));
  } catch {
    return {};
  }
}

function pluginNameFromResource(resource: string): string {
  const clean = resource.replace(/[\\/]+$/, '');
  const base = clean.split(/[\\/]/).pop() || resource;
  return base.replace(/\.(ts|js|mjs|cjs)$/i, '') || base;
}

function mcpStatusDetails(record: Record<string, unknown>): { status: string; error: string } {
  const raw = record.status;
  if (typeof raw === 'string') return { status: raw, error: '' };
  const statusRecord = asRecord(raw);
  return {
    status: textValue(statusRecord.status, 'unknown'),
    error: textValue(statusRecord.error),
  };
}

const MCP_STATUS_LABELS: Record<string, string> = {
  connected: 'Connected',
  disabled: 'Disabled',
  failed: 'Failed',
  needs_auth: 'Needs auth',
  pending: 'Starting',
  unknown: 'Unknown',
};

function mcpStatusLabel(status: string): string {
  return MCP_STATUS_LABELS[status.toLowerCase()] ?? status.replace(/_/g, ' ');
}

function statusTone(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes('fail') || normalized.includes('error')) return 'error';
  if (
    normalized.includes('auth') ||
    normalized.includes('pending') ||
    normalized.includes('starting') ||
    normalized.includes('unknown')
  ) {
    return 'warn';
  }
  if (normalized.includes('disabled') || normalized.includes('inactive') || normalized.includes('blocked')) {
    return 'off';
  }
  return 'on';
}

function pluginResource(plugin: Record<string, unknown>): string {
  const source = asRecord(plugin.source);
  return textValue(source.target) || textValue(source.path) || textValue(plugin.id);
}

function pluginStatus(plugin: Record<string, unknown>): string {
  const state = asRecord(plugin.state);
  return textValue(state.status, textValue(plugin.status, 'active'));
}

function pluginSourceSummary(plugin: Record<string, unknown>): string {
  const source = asRecord(plugin.source);
  const type = textValue(source.type);
  if (type === 'local') {
    return `Local · ${textValue(source.path) || textValue(plugin.id)}`;
  }
  if (type === 'package') {
    return `Package · ${textValue(source.target) || textValue(source.spec) || textValue(plugin.id)}`;
  }
  return type ? `${type} · ${textValue(source.target) || textValue(source.spec) || textValue(plugin.id)}` : 'Installed plugin';
}

function mcpConfigSummary(entry: Record<string, unknown>): string {
  if (Object.keys(entry).length === 0) return '';
  const type = textValue(entry.type);
  const url = textValue(entry.url);
  const commandValue = entry.command;
  const command = Array.isArray(commandValue)
    ? commandValue.map((part) => String(part)).join(' ')
    : textValue(commandValue);
  const target = url || command;
  const typeLabel = type === 'remote' ? 'Remote' : type === 'local' ? 'Local' : type;
  if (typeLabel && target) return `${typeLabel} · ${target}`;
  if (target) return target;
  if (typeLabel) return typeLabel;
  return 'Configured in OpenCode';
}


export default function AgentCenter({ visible = false, initialTab, onClose }: AgentCenterProps) {
  const [tab, setTab] = useState<TabId>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = useStoreSelector(agentStore, (s) => s.status);
  const detection = useStoreSelector(agentStore, (s) => s.detection);
  const activeSessionId = useStoreSelector(agentStore, (s) => s.activeSessionId);
  const sessions = useStoreSelector(agentStore, (s) => s.sessions);
  const storeModels = useStoreSelector(agentStore, (s) => s.models);
  const storeDefaultModel = useStoreSelector(agentStore, (s) => s.defaultModel);
  const outputMap = useStoreValue(outputChannels);
  const logs = outputMap['OpenCode']?.lines ?? [];

  const [models, setModels] = useState<OpenCodeModel[]>([]);
  const [defaultModel, setDefaultModel] = useState<OpenCodeModel | null>(null);
  const [providers, setProviders] = useState<unknown[]>([]);
  const [agents, setAgents] = useState<OpenCodeAgent[]>([]);
  const [commands, setCommands] = useState<OpenCodeCommand[]>([]);
  const [skills, setSkills] = useState<OpenCodeSkill[]>([]);
  const [integrations, setIntegrations] = useState<Record<string, unknown>[]>([]);
  const [credentials, setCredentials] = useState<Record<string, unknown>[]>([]);
  const [mcpServers, setMcpServers] = useState<unknown[]>([]);
  const [mcpResources, setMcpResources] = useState<unknown[]>([]);
  const [plugins, setPlugins] = useState<Record<string, unknown>[]>([]);
  const [savedPermissions, setSavedPermissions] = useState<SavedPermission[]>([]);
  const [configEntries, setConfigEntries] = useState<unknown[]>([]);
  const [commandName, setCommandName] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [commandArgs, setCommandArgs] = useState('');
  const [search, setSearch] = useState('');
  const [attempt, setAttempt] = useState<Record<string, unknown> | null>(null);
  const [attemptIntegrationId, setAttemptIntegrationId] = useState('');
  const [attemptType, setAttemptType] = useState<'oauth' | 'command'>('oauth');
  const [credentialLabel, setCredentialLabel] = useState('');
  const [credentialIntegration, setCredentialIntegration] = useState('');
  const [credentialValue, setCredentialValue] = useState('');
  const [pluginUpdates, setPluginUpdates] = useState<Record<string, unknown>[] | null>(null);
  const [configSource, setConfigSource] = useState<ConfigSourceState>({ path: '', content: '' });
  const [configDraft, setConfigDraft] = useState('');
  const [configDraftDirty, setConfigDraftDirty] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [togglingFeature, setTogglingFeature] = useState<string | null>(null);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  );

  useEffect(() => {
    if (!visible) return;
    if (initialTab && TABS.some((item) => item.id === initialTab)) {
      setTab(initialTab as TabId);
    }
  }, [visible, initialTab]);

  useEffect(() => {
    const handler = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && TABS.some((item) => item.id === tab)) {
        setTab(tab as TabId);
      }
    };
    window.addEventListener('mrcode://center-tab', handler);
    return () => window.removeEventListener('mrcode://center-tab', handler);
  }, []);

  async function loadTab(target: TabId) {
    if (status.state !== 'ready') return;
    setLoading(true);
    setError(null);
    try {
      if (target === 'overview') {
        const config = await agentApi.getConfig();
        setConfigEntries(asArray(config));
      }
      if (target === 'config') {
        const source = normalizeConfigSource(await agentApi.getConfigSource());
        setConfigSource(source);
        if (!configDraftDirty) {
          setConfigDraft(source.content);
        }
      }
      if (target === 'models') {
        const [modelResponse, defaultResponse, providerResponse] = await Promise.all([
          agentApi.listModels(),
          agentApi.getDefaultModel(),
          agentApi.listProviders(),
        ]);
        setModels(asArray<OpenCodeModel>(modelResponse?.data));
        setDefaultModel((defaultResponse?.data ?? null) as OpenCodeModel | null);
        setProviders(asArray(providerResponse?.data));
      }
      if (target === 'agents') {
        const response = await agentApi.listAgents();
        setAgents(asArray<OpenCodeAgent>(response?.data));
      }
      if (target === 'commands') {
        const response = await agentApi.listCommands();
        setCommands(asArray<OpenCodeCommand>(response?.data));
      }
      if (target === 'skills') {
        const [response, sourceResponse] = await Promise.all([
          agentApi.listSkills(),
          agentApi.getConfigSource(),
        ]);
        setSkills(asArray<OpenCodeSkill>(response?.data));
        setConfigSource(normalizeConfigSource(sourceResponse));
      }
      if (target === 'integrations') {
        const [integrationResponse, credentialResponse] = await Promise.all([
          agentApi.listIntegrations(),
          agentApi.listCredentials(),
        ]);
        setIntegrations(asArray<Record<string, unknown>>(integrationResponse?.data));
        setCredentials(asArray<Record<string, unknown>>(credentialResponse?.data));
      }
      if (target === 'mcp') {
        const [serverResponse, resourceResponse, sourceResponse] = await Promise.all([
          agentApi.listMcp(),
          agentApi.listMcpResources(),
          agentApi.getConfigSource(),
        ]);
        setMcpServers(asArray(serverResponse?.data));
        setConfigSource(normalizeConfigSource(sourceResponse));
        const resourcesData = resourceResponse?.data;
        if (Array.isArray(resourcesData)) {
          setMcpResources(resourcesData);
        } else {
          const record = asRecord(resourcesData);
          const resources = record.resources ?? record.data ?? [];
          setMcpResources(asArray(resources));
        }
      }
      if (target === 'plugins') {
        const [response, sourceResponse] = await Promise.all([
          agentApi.listPlugins(),
          agentApi.getConfigSource(),
        ]);
        setPlugins(asArray<Record<string, unknown>>(response?.data));
        setConfigSource(normalizeConfigSource(sourceResponse));
        setPluginUpdates(null);
      }
      if (target === 'permissions') {
        setSavedPermissions(await refreshSavedPermissions());
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!visible) return;
    void loadTab(tab);
  }, [visible, tab, status.state]);

  useEffect(() => {
    if (tab !== 'models') return;
    if (storeModels.length > 0) setModels(storeModels);
    if (storeDefaultModel) setDefaultModel(storeDefaultModel);
  }, [tab, storeModels, storeDefaultModel]);

  useEffect(() => {
    if (!visible || tab !== 'models' || status.state !== 'ready' || models.length > 0) return;
    const timer = window.setTimeout(() => {
      void refreshCatalogs();
      void loadTab('models');
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [visible, tab, status.state, models.length]);

  useEffect(() => {
    if (!visible) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [visible, onClose]);

  if (!visible) return null;

  const filteredCommands = commands.filter((command) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return (
      command.name.toLowerCase().includes(query) ||
      (command.description ?? '').toLowerCase().includes(query)
    );
  });

  async function runCommand(name: string, args: string) {
    setError(null);
    const ok = await runVisualCommand(name, args);
    if (ok) {
      toastStore.show({
        type: 'success',
        message: `Command /${name} started`,
        duration: 2500,
      });
      setCommandName(null);
      setCommandArgs('');
    } else {
      setError(`Failed to run /${name}`);
    }
  }

  async function connectIntegration(integrationId: string, method: Record<string, unknown>) {
    const methodId = textValue(method.id) || textValue(method.methodID);
    const type = methodType(method);
    setError(null);
    try {
      if (type === 'key') {
        const key = await showLocalInputBox('Enter API key', {
          placeholder: textValue(method.placeholder, 'API key'),
        });
        if (!key) return;
        await agentApi.connectIntegrationKey(integrationId, key);
      } else if (type === 'oauth') {
        const response = await agentApi.connectIntegrationOAuth(integrationId, methodId);
        const data = asRecord(response?.data);
        setAttempt(data);
        setAttemptIntegrationId(integrationId);
        setAttemptType('oauth');
      } else if (type === 'command') {
        const response = await agentApi.connectIntegrationCommand(integrationId, methodId);
        const data = asRecord(response?.data);
        setAttempt(data);
        setAttemptIntegrationId(integrationId);
        setAttemptType('command');
      } else if (type === 'env') {
        toastStore.show({
          type: 'info',
          message: `Configure ${integrationId} using environment variables in OpenCode config`,
          duration: 4000,
        });
        return;
      } else {
        await agentApi.connectIntegrationExternal(integrationId, methodId);
      }
      await loadTab('integrations');
      toastStore.show({ type: 'success', message: 'Integration updated', duration: 2500 });
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : String(connectError));
    }
  }

  async function completeAttempt() {
    if (!attempt || !attemptIntegrationId) return;
    const attemptId = textValue(attempt.attemptID) || textValue(attempt.id);
    if (!attemptId) return;
    try {
      if (attemptType === 'oauth') {
        const code = await showLocalInputBox(
          'Paste authorization code (leave empty for automatic completion)',
          { placeholder: 'code' }
        );
        await agentApi.completeIntegrationOAuth(attemptIntegrationId, attemptId, code || undefined);
      } else {
        const response = await agentApi.getIntegrationCommandAttempt(
          attemptIntegrationId,
          attemptId
        );
        setAttempt(asRecord(response?.data));
        toastStore.show({
          type: 'info',
          message: 'Command connection status refreshed',
          duration: 2500,
        });
        return;
      }
      setAttempt(null);
      await loadTab('integrations');
    } catch (completeError) {
      setError(completeError instanceof Error ? completeError.message : String(completeError));
    }
  }

  async function createCredential() {
    if (!credentialIntegration || !credentialValue.trim()) return;
    setError(null);
    try {
      await agentApi.createCredential({
        integrationID: credentialIntegration,
        label: credentialLabel.trim() || undefined,
        value: { type: 'key', key: credentialValue },
        activate: true,
      });
      setCredentialValue('');
      setCredentialLabel('');
      await loadTab('integrations');
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : String(createError));
    }
  }

  async function editSavedPermission(permission: SavedPermission) {
    const action = await showLocalInputBox('Permission action', {
      value: permission.action ?? '',
      placeholder: '*',
    });
    if (action === null) return;
    const resource = await showLocalInputBox('Permission resource', {
      value: permission.resource ?? '',
      placeholder: '*',
    });
    if (resource === null) return;
    try {
      await agentApi.updateSavedPermission(permission.id, { action, resource });
      setSavedPermissions(await refreshSavedPermissions());
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : String(updateError));
    }
  }

  async function removeSavedPermission(permission: SavedPermission) {
    const confirmed = await showConfirmPrompt(
      `Delete saved permission for ${permission.action ?? '*'} ${permission.resource ?? '*'}?`,
      { confirmLabel: 'Delete', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;
    await agentApi.deleteSavedPermission(permission.id);
    setSavedPermissions(await refreshSavedPermissions());
  }

  async function removeCredential(credentialId: string) {
    const confirmed = await showConfirmPrompt('Delete this credential?', {
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;
    await agentApi.deleteCredential(credentialId);
    await loadTab('integrations');
  }

  async function saveConfigDraft() {
    if (savingConfig) return;
    setSavingConfig(true);
    setError(null);
    try {
      const response = asRecord(await agentApi.saveConfigSource(configDraft));
      const content = typeof response.content === 'string' ? response.content : configDraft;
      const path = textValue(response.path, configSource.path);
      setConfigSource({ path, content });
      setConfigDraft(content);
      setConfigDraftDirty(false);
      toastStore.show({ type: 'success', message: 'OpenCode config saved', duration: 2500 });
      void refreshCatalogs();
      await loadTab(tab);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSavingConfig(false);
    }
  }

  async function reloadConfigDraft() {
    setError(null);
    try {
      const source = normalizeConfigSource(await agentApi.getConfigSource());
      setConfigSource(source);
      setConfigDraft(source.content);
      setConfigDraftDirty(false);
      toastStore.show({ type: 'info', message: 'Config reloaded from disk', duration: 2000 });
    } catch (reloadError) {
      setError(reloadError instanceof Error ? reloadError.message : String(reloadError));
    }
  }

  async function toggleFeature(kind: ConfigFeatureKind, resource: string, enabled: boolean) {
    if (!resource || togglingFeature) return;
    const key = `${kind}:${resource}`;
    setTogglingFeature(key);
    setError(null);
    try {
      const baseSource = configDraftDirty ? configDraft : configSource.content;
      const nextSource = setFeatureEnabledInConfig(baseSource || '{}', kind, resource, enabled);
      const response = asRecord(await agentApi.saveConfigSource(nextSource));
      const content = typeof response.content === 'string' ? response.content : nextSource;
      const path = textValue(response.path, configSource.path);
      setConfigSource({ path, content });
      setConfigDraft(content);
      setConfigDraftDirty(false);
      toastStore.show({
        type: 'success',
        message: `${kind === 'mcp' ? 'MCP server' : kind === 'skill' ? 'Skill' : 'Plugin'} ${enabled ? 'enabled' : 'disabled'}`,
        duration: 2500,
      });
      void refreshCatalogs();
      await loadTab(kind === 'skill' ? 'skills' : kind === 'mcp' ? 'mcp' : 'plugins');
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : String(toggleError));
    } finally {
      setTogglingFeature(null);
    }
  }

  const configPolicies = readConfigPolicies(configSource.content);
  const configRecord = safeParseConfig(configSource.content);
  const mcpConfigMap = asRecord(configRecord.mcp);

  const skillRows: Array<{
    resource: string;
    name: string;
    description: string;
    path: string;
    enabled: boolean;
  }> = [];
  const seenSkills = new Set<string>();
  for (const skill of skills) {
    const resource = textValue(skill.id) || textValue(skill.name);
    if (!resource || seenSkills.has(resource)) continue;
    seenSkills.add(resource);
    skillRows.push({
      resource,
      name: textValue(skill.name) || resource,
      description: textValue(skill.description),
      path: textValue(skill.path),
      enabled: !isPolicyDenied(configPolicies, 'skill', resource),
    });
  }
  for (const resource of deniedResources(configPolicies, 'skill')) {
    if (seenSkills.has(resource)) continue;
    seenSkills.add(resource);
    skillRows.push({
      resource,
      name: resource,
      description: 'Disabled by config policy',
      path: '',
      enabled: false,
    });
  }

  const mcpApiMap = new Map<string, Record<string, unknown>>();
  for (const server of mcpServers) {
    const record = asRecord(server);
    const name = textValue(record.name) || textValue(record.id);
    if (name) mcpApiMap.set(name, record);
  }
  const mcpNames = new Set<string>();
  for (const name of mcpApiMap.keys()) mcpNames.add(name);
  for (const name of Object.keys(mcpConfigMap)) mcpNames.add(name);
  for (const name of deniedResources(configPolicies, 'mcp')) mcpNames.add(name);
  const mcpRows = Array.from(mcpNames).map((name) => {
    const apiRecord = mcpApiMap.get(name);
    const configEntry = asRecord(mcpConfigMap[name]);
    const denied = isPolicyDenied(configPolicies, 'mcp', name);
    const details = apiRecord ? mcpStatusDetails(apiRecord) : { status: '', error: '' };
    const status = details.status || (denied ? 'disabled' : 'unknown');
    return {
      name,
      status,
      statusLabel: mcpStatusLabel(status),
      error: details.error,
      summary: mcpConfigSummary(configEntry),
      enabled: !denied,
    };
  });

  const mcpResourceRows = mcpResources.map((resource, index) => {
    const record = asRecord(resource);
    const server = textValue(record.server, 'server');
    const name = textValue(record.name, 'Resource');
    const uri = textValue(record.uri);
    return {
      key: uri || `${server}:${name}:${index}`,
      server,
      name,
      uri,
      description: textValue(record.description),
    };
  });

  const currentPlugins = pluginUpdates ?? plugins;
  const pluginRows: Array<{
    resource: string;
    name: string;
    sourceSummary: string;
    status: string;
    statusLabel: string;
    enabled: boolean;
  }> = [];
  const seenPlugins = new Set<string>();
  for (const plugin of currentPlugins) {
    const source = asRecord(plugin.source);
    if (textValue(source.type) === 'builtin') continue;
    const resource = pluginResource(plugin);
    if (!resource || seenPlugins.has(resource)) continue;
    seenPlugins.add(resource);
    const status = pluginStatus(plugin);
    pluginRows.push({
      resource,
      name: textValue(plugin.id) || pluginNameFromResource(resource),
      sourceSummary: pluginSourceSummary(plugin),
      status,
      statusLabel: status.charAt(0).toUpperCase() + status.slice(1),
      enabled: !isPolicyDenied(configPolicies, 'plugin', resource),
    });
  }
  for (const resource of deniedResources(configPolicies, 'plugin')) {
    if (seenPlugins.has(resource)) continue;
    seenPlugins.add(resource);
    pluginRows.push({
      resource,
      name: pluginNameFromResource(resource),
      sourceSummary: 'Disabled by config policy',
      status: 'disabled',
      statusLabel: 'Disabled',
      enabled: false,
    });
  }

  const builtinPluginRows = plugins
    .filter((plugin) => textValue(asRecord(plugin.source).type) === 'builtin')
    .map((plugin) => textValue(plugin.id) || 'builtin plugin');

  const pluginUpdateTargets = Array.from(
    new Set(
      currentPlugins
        .filter((plugin) => textValue(asRecord(plugin.source).type) !== 'builtin')
        .map((plugin) => {
          const source = asRecord(plugin.source);
          if (textValue(source.type) === 'local') return '';
          return textValue(source.target) || textValue(source.spec) || textValue(plugin.id);
        })
        .filter(Boolean)
    )
  );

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
            {status.state !== 'ready' && tab !== 'overview' && (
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

            {tab === 'overview' && (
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
            )}

            {tab === 'models' && status.state === 'ready' && (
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
            )}

            {tab === 'agents' && status.state === 'ready' && (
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
            )}

            {tab === 'commands' && status.state === 'ready' && (
              <div className="opencode-section">
                <input
                  className="opencode-input"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search commands…"
                />
                {filteredCommands.length === 0 && (
                  <div className="opencode-empty">
                    No custom commands found. Add markdown command files to your OpenCode config.
                  </div>
                )}
                <div className="opencode-list">
                  {filteredCommands.map((command) => (
                    <div className="opencode-row" key={command.name}>
                      <div className="opencode-row-main">
                        <strong>/{command.name}</strong>
                        {command.description && <p>{command.description}</p>}
                      </div>
                      <button
                        className="opencode-btn"
                        onClick={() => {
                          setCommandName(command.name === commandName ? null : command.name);
                          setCommandArgs('');
                        }}
                      >
                        Run
                      </button>
                      {commandName === command.name && (
                        <div className="opencode-inline-form">
                          <input
                            className="opencode-input"
                            autoFocus
                            value={commandArgs}
                            onChange={(event) => setCommandArgs(event.target.value)}
                            placeholder="Arguments"
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                void runCommand(command.name, commandArgs);
                              }
                            }}
                          />
                          <button
                            className="opencode-btn primary"
                            onClick={() => void runCommand(command.name, commandArgs)}
                          >
                            Execute
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'skills' && status.state === 'ready' && (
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
            )}

            {tab === 'integrations' && status.state === 'ready' && (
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
            )}

            {tab === 'mcp' && status.state === 'ready' && (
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
            )}

            {tab === 'plugins' && status.state === 'ready' && (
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
            )}

            {tab === 'permissions' && status.state === 'ready' && (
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
            )}

            {tab === 'config' && status.state === 'ready' && (
              <div className="opencode-section">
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
            )}

            {loading && <div className="opencode-loading">Loading…</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
