import { useEffect, useMemo, useState } from 'react';
import {
  agentApi,
  type AgentModelRef,
  type ConfigScope,
  type OpenCodeAgent,
  type OpenCodeCommand,
  type OpenCodeModel,
  type OpenCodeSkill,
  type SavedPermission,
} from '../../lib/agent/api';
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
} from '../../lib/agent/controller';
import {
  deniedResources,
  extractMcpServersFromConfig,
  isPolicyDenied,
  readConfigPolicies,
  setFeatureEnabledInConfig,
  setMcpServerDisabledInConfig,
  upsertMcpServerInConfig,
  type ConfigFeatureKind,
} from '../../lib/agent/jsonc';
import { agentStore } from '../../stores/agent';
import { workspaceStore } from '../../stores/workspace';
import {
  applyHostSettings,
  settingsStore,
  type AgentModelMap,
  type AutoApproveSettings,
} from '../../lib/settings-store';
import { request } from '../../vscode';
import { useStoreSelector, useStoreValue } from '../../lib/hooks';
import { outputChannels } from '../../stores/outputChannels';
import { showConfirmPrompt, showLocalInputBox } from '../../stores/windowPrompt';
import { toastStore } from '../../lib/error-handler';
import {
  asArray,
  asRecord,
  methodType,
  mcpConfigSummary,
  mcpStatusDetails,
  mcpStatusLabel,
  normalizeConfigSource,
  pluginNameFromResource,
  pluginResource,
  pluginSourceSummary,
  pluginStatus,
  safeParseConfig,
  statusTone,
  textValue,
  type ConfigSourceState,
  type TabId,
  TABS,
} from './helpers';

export function useAgentCenterData(options: { visible: boolean; initialTab?: string }) {
  const { visible, initialTab } = options;
  const [tab, setTab] = useState<TabId>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = useStoreSelector(agentStore, (s) => s.status);
  const storeWorkspaceRoot = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const workspaceRoot = storeWorkspaceRoot ?? status.workspace ?? '';
  const [scopePreference, setScopePreference] = useState<ConfigScope | null>(null);
  const scope: ConfigScope = scopePreference ?? (workspaceRoot ? 'workspace' : 'global');
  const setScope = (next: ConfigScope) => {
    setScopePreference(next);
    setConfigDraftDirty(false);
    setError(null);
  };
  const detection = useStoreSelector(agentStore, (s) => s.detection);
  const activeSessionId = useStoreSelector(agentStore, (s) => s.activeSessionId);
  const sessions = useStoreSelector(agentStore, (s) => s.sessions);
  const storeModels = useStoreSelector(agentStore, (s) => s.models);
  const storeDefaultModel = useStoreSelector(agentStore, (s) => s.defaultModel);
  const outputMap = useStoreValue(outputChannels);
  const autoApprove = useStoreSelector(settingsStore, (state) => state.agent.autoApprove);
  const [autoApprovePending, setAutoApprovePending] = useState<string | null>(null);
  const isolateAgentProfiles = useStoreSelector(
    settingsStore,
    (state) => state.agent.isolateAgentProfiles
  );
  const agentProfiles = useStoreSelector(settingsStore, (state) => state.agent.agentProfiles);
  const [agentProfilePending, setAgentProfilePending] = useState<string | null>(null);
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
  const [configSources, setConfigSources] = useState<Record<ConfigScope, ConfigSourceState>>({
    global: { path: '', content: '' },
    workspace: { path: '', content: '' },
  });
  const configSource = configSources[scope];
  const [configDraft, setConfigDraft] = useState('');
  const [configDraftDirty, setConfigDraftDirty] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [togglingFeature, setTogglingFeature] = useState<string | null>(null);
  const [creatingFeature, setCreatingFeature] = useState(false);

  async function fetchConfigSources(): Promise<Record<ConfigScope, ConfigSourceState>> {
    const [globalResult, workspaceResult] = await Promise.all([
      agentApi.getConfigSource('global', workspaceRoot || null),
      workspaceRoot
        ? agentApi
            .getConfigSource('workspace', workspaceRoot)
            .catch(() => ({ path: '', content: '', scope: 'workspace' as const }))
        : Promise.resolve({ path: '', content: '', scope: 'workspace' as const }),
    ]);
    const next: Record<ConfigScope, ConfigSourceState> = {
      global: normalizeConfigSource(globalResult),
      workspace: normalizeConfigSource(workspaceResult),
    };
    setConfigSources(next);
    return next;
  }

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
        const source = normalizeConfigSource(
          await agentApi.getConfigSource(scope, workspaceRoot || null)
        );
        setConfigSources((current) => ({ ...current, [scope]: source }));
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
      if (target === 'profiles') {
        const [agentResponse, modelResponse, defaultResponse] = await Promise.all([
          agentApi.listAgents(),
          agentApi.listModels(),
          agentApi.getDefaultModel(),
        ]);
        setAgents(asArray<OpenCodeAgent>(agentResponse?.data));
        setModels(asArray<OpenCodeModel>(modelResponse?.data));
        setDefaultModel((defaultResponse?.data ?? null) as OpenCodeModel | null);
      }
      if (target === 'commands') {
        const response = await agentApi.listCommands();
        setCommands(asArray<OpenCodeCommand>(response?.data));
      }
      if (target === 'skills') {
        const [response] = await Promise.all([
          agentApi.listSkills(workspaceRoot || null),
          fetchConfigSources(),
        ]);
        setSkills(asArray<OpenCodeSkill>(response?.data));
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
        const [serverResponse, resourceResponse] = await Promise.all([
          agentApi.listMcp(workspaceRoot || null),
          agentApi.listMcpResources(workspaceRoot || null),
          fetchConfigSources(),
        ]);
        setMcpServers(asArray(serverResponse?.data));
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
          agentApi.getConfigSource(scope, workspaceRoot || null),
        ]);
        setPlugins(asArray<Record<string, unknown>>(response?.data));
        setConfigSources((current) => ({
          ...current,
          [scope]: normalizeConfigSource(sourceResponse),
        }));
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
  }, [visible, tab, status.state, scope, workspaceRoot]);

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
      const response = asRecord(
        await agentApi.saveConfigSource(configDraft, scope, workspaceRoot || null)
      );
      const content = typeof response.content === 'string' ? response.content : configDraft;
      const path = textValue(response.path, configSource.path);
      const nextSource = { path, content };
      setConfigSources((current) => ({ ...current, [scope]: nextSource }));
      setConfigDraft(content);
      setConfigDraftDirty(false);
      toastStore.show({
        type: 'success',
        message: `OpenCode ${scope} config saved`,
        duration: 2500,
      });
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
      const source = normalizeConfigSource(
        await agentApi.getConfigSource(scope, workspaceRoot || null)
      );
      setConfigSources((current) => ({ ...current, [scope]: source }));
      setConfigDraft(source.content);
      setConfigDraftDirty(false);
      toastStore.show({ type: 'info', message: 'Config reloaded from disk', duration: 2000 });
    } catch (reloadError) {
      setError(reloadError instanceof Error ? reloadError.message : String(reloadError));
    }
  }

  async function updateAutoApprove(
    key: keyof AutoApproveSettings,
    value: boolean,
    scope?: 'workspace' | 'global'
  ) {
    if (autoApprovePending) return;
    setAutoApprovePending(key);
    setError(null);
    try {
      const response = await request<Partial<AutoApproveSettings>>('host_update_auto_approve', {
        key,
        value,
        ...(scope ? { scope } : {}),
      });
      if (response && typeof response === 'object') {
        applyHostSettings({ autoApprove: response });
      }
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : String(updateError));
    } finally {
      setAutoApprovePending(null);
    }
  }

  async function updateAgentProfiles(updates: {
    enabled?: boolean;
    profiles?: Record<string, AgentModelRef | null>;
  }) {
    setAgentProfilePending(updates.enabled !== undefined ? 'enabled' : Object.keys(updates.profiles ?? {})[0] ?? 'profiles');
    setError(null);
    try {
      const response = await request<Record<string, unknown>>('host_update_agent_profiles', updates);
      if (response && typeof response === 'object') {
        applyHostSettings({
          isolateAgentProfiles:
            typeof response.isolateAgentProfiles === 'boolean'
              ? response.isolateAgentProfiles
              : undefined,
          agentProfiles: response.agentProfiles,
        });
      }
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : String(updateError));
    } finally {
      setAgentProfilePending(null);
    }
  }

  async function toggleFeature(kind: ConfigFeatureKind, resource: string, enabled: boolean) {
    if (!resource || togglingFeature) return;
    const key = `${kind}:${resource}`;
    setTogglingFeature(key);
    setError(null);
    try {
      const scopeSource = configSources[scope];
      let nextSource: string;
      if (
        kind === 'mcp' &&
        extractMcpServersFromConfig(scopeSource.content)[resource]
      ) {
        nextSource = setMcpServerDisabledInConfig(
          scopeSource.content,
          resource,
          !enabled
        );
      } else {
        const baseSource =
          tab === 'config' && configDraftDirty ? configDraft : scopeSource.content;
        nextSource = setFeatureEnabledInConfig(
          baseSource || '{}',
          kind,
          resource,
          enabled
        );
      }
      const response = asRecord(
        await agentApi.saveConfigSource(nextSource, scope, workspaceRoot || null)
      );
      const content = typeof response.content === 'string' ? response.content : nextSource;
      const path = textValue(response.path, scopeSource.path);
      const nextSourceState = { path, content };
      setConfigSources((current) => ({ ...current, [scope]: nextSourceState }));
      if (tab === 'config') {
        setConfigDraft(content);
        setConfigDraftDirty(false);
      }
      toastStore.show({
        type: 'success',
        message: `${kind === 'mcp' ? 'MCP server' : kind === 'skill' ? 'Skill' : 'Plugin'} ${enabled ? 'enabled' : 'disabled'} in ${scope}`,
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

  async function createSkill(input: {
    id: string;
    name?: string;
    description?: string;
    content?: string;
  }): Promise<boolean> {
    if (creatingFeature) return false;
    if (scope === 'workspace' && !workspaceRoot) {
      setError('Open a workspace folder before creating a workspace skill.');
      return false;
    }
    setCreatingFeature(true);
    setError(null);
    try {
      const result = await agentApi.createSkill({
        scope,
        id: input.id,
        name: input.name,
        description: input.description,
        content: input.content,
        directory: workspaceRoot || null,
      });
      toastStore.show({
        type: 'success',
        message: `Skill "${result.id}" created in ${scope}`,
        duration: 2500,
      });
      void refreshCatalogs();
      await loadTab('skills');
      return true;
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : String(createError));
      return false;
    } finally {
      setCreatingFeature(false);
    }
  }

  async function createMcpServer(input: {
    name: string;
    config: Record<string, unknown>;
  }): Promise<boolean> {
    if (creatingFeature) return false;
    const name = input.name.trim();
    if (!name) {
      setError('MCP server name is required.');
      return false;
    }
    if (scope === 'workspace' && !workspaceRoot) {
      setError('Open a workspace folder before creating a workspace MCP server.');
      return false;
    }
    const scopeSource = configSources[scope];
    if (extractMcpServersFromConfig(scopeSource.content)[name]) {
      setError(`MCP server "${name}" already exists in ${scope} config.`);
      return false;
    }
    setCreatingFeature(true);
    setError(null);
    try {
      const nextSource = upsertMcpServerInConfig(
        scopeSource.content || '{}',
        name,
        input.config
      );
      const response = asRecord(
        await agentApi.saveConfigSource(nextSource, scope, workspaceRoot || null)
      );
      const content = typeof response.content === 'string' ? response.content : nextSource;
      const path = textValue(response.path, scopeSource.path);
      setConfigSources((current) => ({
        ...current,
        [scope]: { path, content },
      }));
      toastStore.show({
        type: 'success',
        message: `MCP server "${name}" added to ${scope} config`,
        duration: 2500,
      });
      void refreshCatalogs();
      await loadTab('mcp');
      return true;
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : String(createError));
      return false;
    } finally {
      setCreatingFeature(false);
    }
  }

  const configPolicies = readConfigPolicies(configSource.content);
  const configRecord = safeParseConfig(configSource.content);
  const mcpConfigMap = asRecord(configRecord.mcp);

  function isInsideWorkspace(filePath: string): boolean {
    if (!workspaceRoot || !filePath) return false;
    const root = workspaceRoot.replace(/\\/g, '/').replace(/\/+$/, '');
    const candidate = filePath.replace(/\\/g, '/');
    return candidate === root || candidate.startsWith(`${root}/`);
  }

  const scopedPolicies: Record<ConfigScope, ReturnType<typeof readConfigPolicies>> = {
    global: readConfigPolicies(configSources.global.content),
    workspace: readConfigPolicies(configSources.workspace.content),
  };
  const scopedMcpConfig: Record<ConfigScope, Record<string, Record<string, unknown>>> = {
    global: extractMcpServersFromConfig(configSources.global.content),
    workspace: extractMcpServersFromConfig(configSources.workspace.content),
  };

  const skillRowsByScope: Record<
    ConfigScope,
    Array<{
      resource: string;
      name: string;
      description: string;
      path: string;
      enabled: boolean;
    }>
  > = { global: [], workspace: [] };
  const seenSkillsByScope: Record<ConfigScope, Set<string>> = {
    global: new Set(),
    workspace: new Set(),
  };
  for (const skill of skills) {
    const resource = textValue(skill.id) || textValue(skill.name);
    if (!resource) continue;
    const skillPath = textValue(skill.path);
    const skillScope: ConfigScope = isInsideWorkspace(skillPath) ? 'workspace' : 'global';
    const seen = seenSkillsByScope[skillScope];
    if (seen.has(resource)) continue;
    seen.add(resource);
    skillRowsByScope[skillScope].push({
      resource,
      name: textValue(skill.name) || resource,
      description: textValue(skill.description),
      path: skillPath,
      enabled: !isPolicyDenied(scopedPolicies[skillScope], 'skill', resource),
    });
  }
  for (const skillScope of ['global', 'workspace'] as ConfigScope[]) {
    const seen = seenSkillsByScope[skillScope];
    for (const resource of deniedResources(scopedPolicies[skillScope], 'skill')) {
      if (seen.has(resource)) continue;
      seen.add(resource);
      skillRowsByScope[skillScope].push({
        resource,
        name: resource,
        description: 'Disabled by config policy',
        path: '',
        enabled: false,
      });
    }
  }
  const skillRows = skillRowsByScope[scope];
  const skillScopeCounts = {
    global: skillRowsByScope.global.length,
    workspace: skillRowsByScope.workspace.length,
  };

  const mcpApiMap = new Map<string, Record<string, unknown>>();
  for (const server of mcpServers) {
    const record = asRecord(server);
    const name = textValue(record.name) || textValue(record.id);
    if (name) mcpApiMap.set(name, record);
  }
  const workspaceMcpNames = new Set<string>([
    ...Object.keys(scopedMcpConfig.workspace),
    ...deniedResources(scopedPolicies.workspace, 'mcp'),
  ]);
  const globalMcpNames = new Set<string>();
  for (const name of mcpApiMap.keys()) {
    if (!workspaceMcpNames.has(name)) globalMcpNames.add(name);
  }
  for (const name of Object.keys(scopedMcpConfig.global)) {
    if (!workspaceMcpNames.has(name)) globalMcpNames.add(name);
  }
  for (const name of deniedResources(scopedPolicies.global, 'mcp')) {
    if (!workspaceMcpNames.has(name)) globalMcpNames.add(name);
  }
  const mcpNamesByScope: Record<ConfigScope, Set<string>> = {
    global: globalMcpNames,
    workspace: workspaceMcpNames,
  };
  const mcpRowsByScope: Record<
    ConfigScope,
    Array<{
      name: string;
      status: string;
      statusLabel: string;
      error: string;
      summary: string;
      enabled: boolean;
    }>
  > = { global: [], workspace: [] };
  for (const mcpScope of ['global', 'workspace'] as ConfigScope[]) {
    mcpRowsByScope[mcpScope] = Array.from(mcpNamesByScope[mcpScope]).map((name) => {
      const apiRecord = mcpApiMap.get(name);
      const configEntry = asRecord(scopedMcpConfig[mcpScope][name]);
      const denied = isPolicyDenied(scopedPolicies[mcpScope], 'mcp', name);
      const configDisabled = configEntry.disabled === true;
      const details = apiRecord ? mcpStatusDetails(apiRecord) : { status: '', error: '' };
      const status =
        details.status ||
        (denied || configDisabled ? 'disabled' : 'unknown');
      return {
        name,
        status,
        statusLabel: mcpStatusLabel(status),
        error: details.error,
        summary: mcpConfigSummary(configEntry),
        enabled: !denied && !configDisabled,
      };
    });
  }
  const mcpRows = mcpRowsByScope[scope];
  const mcpScopeCounts = {
    global: mcpRowsByScope.global.length,
    workspace: mcpRowsByScope.workspace.length,
  };
  const mcpNames = mcpNamesByScope[scope];
  const seenSkills = seenSkillsByScope[scope];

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

  return {
    loadTab,
    runCommand,
    connectIntegration,
    completeAttempt,
    createCredential,
    editSavedPermission,
    removeSavedPermission,
    removeCredential,
    saveConfigDraft,
    reloadConfigDraft,
    toggleFeature,
    createSkill,
    createMcpServer,
    scope,
    setScope,
    workspaceRoot,
    hasWorkspace: Boolean(workspaceRoot),
    skillScopeCounts,
    mcpScopeCounts,
    updateAutoApprove,
    autoApprove,
    autoApprovePending,
    isolateAgentProfiles,
    agentProfiles,
    agentProfilePending,
    updateAgentProfiles,
    status,
    detection,
    activeSessionId,
    sessions,
    storeModels,
    storeDefaultModel,
    outputMap,
    logs,
    activeSession,
    filteredCommands,
    skillRows,
    pluginRows,
    configPolicies,
    configRecord,
    mcpConfigMap,
    seenSkills,
    mcpApiMap,
    mcpNames,
    mcpRows,
    mcpResourceRows,
    currentPlugins,
    seenPlugins,
    builtinPluginRows,
    pluginUpdateTargets,
    tab,
    setTab,
    loading,
    setLoading,
    error,
    setError,
    models,
    setModels,
    defaultModel,
    setDefaultModel,
    providers,
    setProviders,
    agents,
    setAgents,
    commands,
    setCommands,
    skills,
    setSkills,
    integrations,
    setIntegrations,
    credentials,
    setCredentials,
    mcpServers,
    setMcpServers,
    mcpResources,
    setMcpResources,
    plugins,
    setPlugins,
    savedPermissions,
    setSavedPermissions,
    configEntries,
    setConfigEntries,
    commandName,
    setCommandName,
    modelSearch,
    setModelSearch,
    commandArgs,
    setCommandArgs,
    search,
    setSearch,
    attempt,
    setAttempt,
    attemptIntegrationId,
    setAttemptIntegrationId,
    attemptType,
    setAttemptType,
    credentialLabel,
    setCredentialLabel,
    credentialIntegration,
    setCredentialIntegration,
    credentialValue,
    setCredentialValue,
    pluginUpdates,
    setPluginUpdates,
    configSources,
    configSource,
    configDraft,
    setConfigDraft,
    configDraftDirty,
    setConfigDraftDirty,
    savingConfig,
    setSavingConfig,
    togglingFeature,
    setTogglingFeature,
    creatingFeature,
  };
}

export type AgentCenterModel = ReturnType<typeof useAgentCenterData>;
