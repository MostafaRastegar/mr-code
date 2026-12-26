'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { invoke, open as openFileDialog } from '../lib/tauri';
import { listenHost, request } from '../vscode';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { editorStore, isDocumentDirty } from '../stores/editor';
import { showDiff } from '../stores/diffViewer';
import { settingsStore } from '../lib/settings-store';
import {
  dispatchWindowDetailEvent,
  dispatchWindowEvent,
  WindowEventName,
} from '../lib/contracts/events';
import {
  agentStore,
  type AgentMessage,
  type AgentPermission,
  type AgentSession,
} from '../stores/agent';
import {
  abortCurrentSession,
  archiveSession,
  cancelAgentForm,
  cancelInboxItem,
  clearAgentError,
  compactSession,
  createSession,
  deleteSession,
  ensureAgent,
  forkSession,
  generateSideQuestion,
  listSkills,
  loadMoreSessions,
  refreshCatalogs,
  refreshSessions,
  renameSession,
  replyAgentForm,
  respondPermission,
  revertClear,
  revertCommit,
  revertStage,
  runCommandOnSession,
  runShellCommand,
  searchAgentFiles,
  searchSessions,
  selectSession,
  sendPrompt,
  setSelectedAgent,
  setSelectedModel,
  startAgent,
  stopAgent,
} from '../lib/agent/controller';
import {
  agentApi,
  type AgentForm,
  type AgentModelRef,
  type OpenCodeModel,
  type OpenCodeSkill,
} from '../lib/agent/api';
import {
  getPermissionTargetPaths,
  languageForPath,
  parsePatchToSides,
  permissionSessionId,
} from '../lib/agent/permissions';
import { mergeMessagesWithStreaming } from '../lib/agent/streaming';
import { getTextDirection, textLang } from '../lib/agent/text-direction';
import { showConfirmPrompt, showLocalInputBox } from '../stores/windowPrompt';
import { toastStore } from '../lib/error-handler';
import {
  AgentBtwPanel,
  AgentChangesPanel,
  AgentChatPanel,
  AgentComposer,
  AgentContextPanel,
  AgentHeader,
  AgentSetup,
  AgentSessionBar,
  FormModal,
} from './agent';
import {
  BUILTIN_COMMANDS,
  type AgentProfile,
  type BtwEntry,
  type ChatItem,
  type ComposerSuggestion,
  type ComposerTrigger,
  buildChatItems,
  cloneAgentProfile,
  cloneModelRef,
  extractSearchPath,
  fileNameFromPath,
  formatSelectionForComposer,
  isSessionBusy,
  messageCopyText,
  messageHasRunningBackground,
  modelRefFromOpenCodeModel,
  normalizeStoredProfile,
  readStoredTabProfiles,
  sameModelRef,
} from './agent/helpers';
import {
  deriveChanges,
  deriveContextUsage,
  formatTokenCount,
  type AgentTabId,
  type ChangeItem,
} from './agent/projections';
import './AgentView.css';

const RESOLVED_CHANGES_STORAGE_KEY = 'forge-agent-resolved-changes';
const TAB_PROFILES_STORAGE_KEY = 'forge-agent-tab-profiles';
const DRAFT_SESSION_KEY = '__draft__';
const COMPOSER_HEIGHT_DEFAULT = 64;
const COMPOSER_HEIGHT_MIN = 48;
const COMPOSER_HEIGHT_MAX = 320;

function resolveWorkspaceFilePath(path: string): string {
  if (!path) return path;
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return path;
  return rootPath ? `${rootPath.replace(/[\\/]+$/, '')}/${path.replace(/^[\\/]+/, '')}` : path;
}

export default function AgentView() {
  const status = useStoreSelector(agentStore, (s) => s.status);
  const detection = useStoreSelector(agentStore, (s) => s.detection);
  const sessions = useStoreSelector(agentStore, (s) => s.sessions);
  const activeSessionId = useStoreSelector(agentStore, (s) => s.activeSessionId);
  const messages = useStoreSelector(agentStore, (s) => s.messages);
  const permissions = useStoreSelector(agentStore, (s) => s.permissions);
  const forms = useStoreSelector(agentStore, (s) => s.forms);
  const inbox = useStoreSelector(agentStore, (s) => s.inbox);
  const agents = useStoreSelector(agentStore, (s) => s.agents);
  const commands = useStoreSelector(agentStore, (s) => s.commands);
  const models = useStoreSelector(agentStore, (s) => s.models);
  const defaultModel = useStoreSelector(agentStore, (s) => s.defaultModel);
  const streaming = useStoreSelector(agentStore, (s) => s.streaming);
  const streamingProjection = useStoreSelector(agentStore, (s) => s.streamingProjection);
  const loadingSessions = useStoreSelector(agentStore, (s) => s.loadingSessions);
  const loadingMessages = useStoreSelector(agentStore, (s) => s.loadingMessages);
  const starting = useStoreSelector(agentStore, (s) => s.starting);
  const error = useStoreSelector(agentStore, (s) => s.error);
  const selectedAgent = useStoreSelector(agentStore, (s) => s.selectedAgent);
  const hasMoreSessions = useStoreSelector(agentStore, (s) => s.hasMoreSessions);
  const resyncing = useStoreSelector(agentStore, (s) => s.resyncing);
  const storeRootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const rootPath = storeRootPath ?? status.workspace ?? null;
  const contextUsage = useStoreSelector(agentStore, (s) => s.contextUsage);
  const editorState = useStoreValue(editorStore);
  const binaryPath = useStoreSelector(settingsStore, (s) => s.agent?.binaryPath ?? '');

  const [composer, setComposer] = useState('');
  const [composerHeight, setComposerHeight] = useState(() => {
    if (typeof window === 'undefined') return COMPOSER_HEIGHT_DEFAULT;
    try {
      const stored = Number(window.localStorage.getItem('forge-agent-composer-height'));
      return Number.isFinite(stored) && stored > 0
        ? Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, stored)))
        : COMPOSER_HEIGHT_DEFAULT;
    } catch {
      return COMPOSER_HEIGHT_DEFAULT;
    }
  });
  const [sending, setSending] = useState(false);
  const [btwAsking, setBtwAsking] = useState(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [searchResults, setSearchResults] = useState<AgentSession[] | null>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [variantMenuOpen, setVariantMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [composerTrigger, setComposerTrigger] = useState<ComposerTrigger | null>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const composerResizeRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);
  const lastPromptRef = useRef<{ sessionId: string | null; text: string }>({
    sessionId: null,
    text: '',
  });
  const suggestionPopupRef = useRef<HTMLDivElement | null>(null);
  const sessionPickerRef = useRef<HTMLDivElement | null>(null);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const effortPickerRef = useRef<HTMLDivElement | null>(null);
  const agentPickerRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const [attachFiles, setAttachFiles] = useState<Array<{ uri: string; name: string }>>([]);
  const [attachAgents, setAttachAgents] = useState<string[]>([]);
  const [attachSkills, setAttachSkills] = useState<import('../lib/agent/api').OpenCodeSkill[]>([]);
  const [skills, setSkills] = useState<import('../lib/agent/api').OpenCodeSkill[]>([]);
  const [shellMode, setShellMode] = useState(false);
  const [shellResult, setShellResult] = useState<{
    command: string;
    status?: string;
    output?: string;
    id?: string;
  } | null>(null);
  const [activeForm, setActiveForm] = useState<import('../lib/agent/api').AgentForm | null>(null);
  const [btwEntries, setBtwEntries] = useState<Record<string, BtwEntry[]>>({});
  const btwListRef = useRef<HTMLDivElement | null>(null);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AgentTabId>('chat');
  const [autoContext, setAutoContext] = useState(() => {
    if (typeof window === 'undefined') return { openTabs: true, gitChanges: true };
    try {
      const raw = window.localStorage.getItem('forge-agent-auto-context');
      if (!raw) return { openTabs: true, gitChanges: true };
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        openTabs: parsed.openTabs !== false,
        gitChanges: parsed.gitChanges !== false,
      };
    } catch {
      return { openTabs: true, gitChanges: true };
    }
  });
  const [resolvedChangeKeys, setResolvedChangeKeys] = useState<Record<string, string[]>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(RESOLVED_CHANGES_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const result: Record<string, string[]> = {};
      for (const [sessionId, keys] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(keys)) continue;
        const clean = keys.filter((key): key is string => typeof key === 'string' && key.length > 0);
        if (clean.length > 0) result[sessionId] = Array.from(new Set(clean));
      }
      return result;
    } catch {
      return {};
    }
  });
  const [resolvingChangeIds, setResolvingChangeIds] = useState<string[]>([]);
  const [bulkResolving, setBulkResolving] = useState(false);
  const [gitChangePaths, setGitChangePaths] = useState<string[]>([]);
  const [sessionProfiles, setSessionProfiles] = useState<Record<string, AgentProfile>>(
    readStoredTabProfiles
  );
  const lastAppliedProfileSessionRef = useRef<string | null>(null);
  const profileApplyChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingNewSessionProfileRef = useRef<AgentProfile | null>(null);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  );
  const activeProfileKey = activeSessionId ?? DRAFT_SESSION_KEY;

  const activeProfile = sessionProfiles[activeProfileKey] ?? {
    agent: activeSession?.agent || selectedAgent || 'build',
    model:
      cloneModelRef(activeSession?.model) ?? modelRefFromOpenCodeModel(defaultModel),
  };
  const activeModel =
    cloneModelRef(activeProfile.model) ??
    cloneModelRef(activeSession?.model) ??
    modelRefFromOpenCodeModel(defaultModel);

  useEffect(() => {
    setSelectedMessageId(null);
  }, [activeSessionId]);

  useEffect(() => {
    if (!fullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreen]);

  const displayMessages = useMemo(
    () => mergeMessagesWithStreaming(messages, streamingProjection),
    [messages, streamingProjection]
  );
  const chatItems = useMemo(() => {
    const items: ChatItem[] = [];
    let activity: AgentMessage[] = [];
    const flushActivity = () => {
      if (activity.length === 0) return;
      const first = activity[0];
      items.push({
        key: `activity:${first.id || items.length}`,
        kind: 'activity',
        messages: activity,
      });
      activity = [];
    };
    return buildChatItems(displayMessages);
  }, [displayMessages]);

  const chatItemKey = useCallback((item: ChatItem) => item.key, []);
  const activeForms = useMemo(
    () =>
      forms.filter(
        (form) => !form.sessionID || !activeSessionId || form.sessionID === activeSessionId
      ),
    [forms, activeSessionId]
  );
  const activeBtwEntries = activeSessionId ? btwEntries[activeSessionId] ?? [] : [];
  const visibleSessions = sessionSearch.trim() && searchResults ? searchResults : sessions;
  const modelOptions = useMemo(() => {
    if (
      defaultModel &&
      !models.some(
        (model) =>
          model.providerID === defaultModel.providerID &&
          (model.modelID ?? model.id) === (defaultModel.modelID ?? defaultModel.id)
      )
    ) {
      return [defaultModel, ...models];
    }
    return models;
  }, [models, defaultModel]);
  const currentModel = useMemo(() => {
    const matches = (model: import('../lib/agent/api').OpenCodeModel, ref?: { id?: string; providerID?: string }) =>
      Boolean(ref && ref.id) &&
      (!ref?.providerID || model.providerID === ref?.providerID) &&
      (model.modelID === ref?.id || model.id === ref?.id);
    if (activeModel) return modelOptions.find((model) => matches(model, activeModel));
    if (defaultModel) {
      return modelOptions.find((model) => matches(model, defaultModel)) ?? defaultModel;
    }
    return modelOptions[0];
  }, [activeModel, modelOptions, defaultModel]);
  const filteredModelOptions = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return modelOptions;
    return modelOptions.filter((model) => {
      const providerId = model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
      const label = `${model.name ?? ''} ${model.modelID ?? model.id} ${model.id} ${providerId}`;
      return label.toLowerCase().includes(query);
    });
  }, [modelOptions, modelSearch]);
  const modelVariants = useMemo(() => {
    const variants = (currentModel?.variants ?? []).filter((variant) => variant.id || variant.name);
    if (variants.length > 0) return variants;
    if (activeModel?.variant) return [{ id: activeModel.variant, name: activeModel.variant }];
    return [];
  }, [currentModel, activeModel]);
  const activeVariant =
    activeModel?.variant ?? modelVariants[0]?.id ?? modelVariants[0]?.name ?? '';

  const composerSuggestions = useMemo<ComposerSuggestion[]>(() => {
    const btwActive = activeTab === 'btw';
    if (!composerTrigger || (shellMode && !btwActive)) return [];
    const query = composerTrigger.query.trim().toLowerCase();
    const matches = (value: string | undefined) =>
      !query || (value ?? '').toLowerCase().includes(query);
    if (composerTrigger.kind === 'command') {
      const availableBuiltins = btwActive
        ? BUILTIN_COMMANDS.filter((command) => command.name === 'btw')
        : BUILTIN_COMMANDS;
      const builtins: ComposerSuggestion[] = availableBuiltins
        .filter(
          (command) =>
            matches(command.name) || matches(command.label) || matches(command.description)
        )
        .map((command) => ({
          key: `builtin:${command.name}`,
          group: 'Actions',
          kind: 'builtin',
          name: command.name,
          label: `/${command.name}`,
          description: command.description,
        }));
      const builtinNames = new Set<string>(availableBuiltins.map((command) => command.name));
      const opencode: ComposerSuggestion[] = (btwActive ? [] : commands)
        .filter(
          (command) =>
            !builtinNames.has(command.name) &&
            (matches(command.name) || matches(command.description))
        )
        .map((command) => ({
          key: `command:${command.name}`,
          group: 'OpenCode commands',
          kind: 'command',
          name: command.name,
          label: `/${command.name}`,
          description: command.description,
        }));
      return [...builtins, ...opencode];
    }
    if (btwActive) return [];
    const mentionAgents = (
      agents.length > 0
        ? agents
            .filter((agent) => !agent.hidden)
            .sort(
              (a, b) => (a.mode === 'primary' ? 0 : 1) - (b.mode === 'primary' ? 0 : 1)
            )
        : [{ id: 'build', name: 'Build' }]
    )
      .filter((agent) => matches(agent.id) || matches(agent.name) || matches(agent.description))
      .map<ComposerSuggestion>((agent) => ({
        key: `agent:${agent.id}`,
        group: 'Agents',
        kind: 'agent',
        name: agent.id,
        label: `@${agent.id}`,
        description: agent.name && agent.name !== agent.id ? agent.name : 'Agent mode',
      }));
    const mentionSkills = skills
      .filter((skill) => matches(skill.name) || matches(skill.description))
      .map<ComposerSuggestion>((skill) => ({
        key: `skill:${skill.name}`,
        group: 'Skills',
        kind: 'skill',
        name: skill.name,
        label: `@${skill.name}`,
        description: skill.description ?? 'Skill',
        skill,
      }));
    const mentionFileItems = mentionFiles.map<ComposerSuggestion>((path) => ({
      key: `file:${path}`,
      group: 'Files',
      kind: 'file',
      name: fileNameFromPath(path),
      label: fileNameFromPath(path),
      description: path,
      path,
    }));
    return [...mentionAgents, ...mentionSkills, ...mentionFileItems];
  }, [composerTrigger, shellMode, activeTab, commands, agents, skills, mentionFiles]);

  useEffect(() => {
    void ensureAgent();
  }, [rootPath, binaryPath]);

  useEffect(() => {
    if (status.state !== 'ready') return;
    let cancelled = false;
    void listSkills().then((items) => {
      if (!cancelled) setSkills(items);
    });
    return () => {
      cancelled = true;
    };
  }, [status.state]);

  useEffect(() => {
    if (activeTab !== 'context' || !autoContext.gitChanges) return;
    let cancelled = false;
    void fetchGitChangePaths().then((paths) => {
      if (!cancelled) setGitChangePaths(paths);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, autoContext.gitChanges, rootPath]);

  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    setSessionProfiles((current) => {
      if (current[key]) return current;
      if (activeSessionId && pendingNewSessionProfileRef.current) {
        return { ...current, [key]: cloneAgentProfile(pendingNewSessionProfileRef.current) };
      }
      return { ...current, [key]: activeProfile };
    });
  }, [activeSessionId, activeSession?.agent, activeSession?.model, defaultModel, selectedAgent]);

  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    const fallback =
      cloneModelRef(activeSession?.model) ?? modelRefFromOpenCodeModel(defaultModel);
    if (!fallback) return;
    setSessionProfiles((current) => {
      const existing = current[key];
      if (!existing || existing.model) return current;
      return { ...current, [key]: { ...existing, model: cloneModelRef(fallback) } };
    });
  }, [activeSessionId, activeSession?.model, defaultModel]);

  useEffect(() => {
    if (!activeSessionId || status.state !== 'ready') return;
    if (lastAppliedProfileSessionRef.current === activeSessionId) return;
    const profile = sessionProfiles[activeSessionId];
    if (!profile) return;
    lastAppliedProfileSessionRef.current = activeSessionId;
    void applyProfileToSession(profile);
  }, [activeSessionId, status.state, sessionProfiles]);

  useEffect(() => {
    if (!activeForm && activeForms.length > 0) {
      setActiveForm(activeForms[0]);
    }
  }, [activeForms, activeForm]);

  useEffect(() => {
    const node = btwListRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [activeSessionId, activeBtwEntries.length]);

  useEffect(() => {
    if (activeForm && !forms.some((form) => form.id === activeForm.id)) {
      setActiveForm(null);
    }
  }, [forms, activeForm]);

  useEffect(() => {
    if (!sessionMenuOpen && !sessionSearch.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchSessions(sessionSearch.trim()).then(setSearchResults);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [sessionMenuOpen, sessionSearch]);

  const mentionQuery =
    composerTrigger?.kind === 'mention' && !shellMode ? composerTrigger.query.trim() : null;

  useEffect(() => {
    if (mentionQuery === null) {
      setMentionFiles([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        void searchAgentFiles(mentionQuery, 'file')
          .then((items) => {
            if (!cancelled) {
              setMentionFiles(items.map(extractSearchPath).filter(Boolean).slice(0, 20));
            }
          })
          .catch(() => {
            if (!cancelled) setMentionFiles([]);
          });
      },
      mentionQuery ? 160 : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mentionQuery]);

  useEffect(() => {
    setSuggestionIndex(0);
  }, [composerTrigger?.kind, composerTrigger?.query]);

  function placeComposerText(text: string) {
    setComposer(text);
    setComposerTrigger(null);
    setSuggestionIndex(0);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = text.length;
      node.setSelectionRange(position, position);
    });
  }

  function latestUserPromptText(): string {
    const recent = lastPromptRef.current;
    if (recent.text && recent.sessionId === activeSessionId) return recent.text;
    for (let index = displayMessages.length - 1; index >= 0; index -= 1) {
      const message = displayMessages[index];
      if (message.type === 'user' || message.role === 'user') {
        const text = message.content;
        let extracted = '';
        if (Array.isArray(text)) {
          const parts = text.filter(
            (part) =>
              Boolean(part) &&
              typeof part === 'object' &&
              (part as { type?: string; text?: string }).type === 'text'
          )
            .map((part) => (part as { text?: string }).text ?? '')
            .filter(Boolean);
          if (parts.length > 0) extracted = parts.join('\n\n');
        } else {
          extracted = typeof text === 'string' ? text : '';
        }
        if (!extracted && typeof message.text === 'string') extracted = message.text;
        if (extracted.trim()) return extracted;
      }
    }
    return '';
  }

  function promptMessageForRevert(target: AgentMessage): AgentMessage | null {
    if (target.type === 'user' || target.role === 'user') return target;
    const targetIndex = displayMessages.findIndex((message) => message.id === target.id);
    const startIndex = targetIndex >= 0 ? targetIndex : displayMessages.length - 1;
    for (let index = startIndex; index >= 0; index -= 1) {
      const message = displayMessages[index];
      if (message.type === 'user' || message.role === 'user') {
        const text = message.content;
        let extracted = '';
        if (Array.isArray(text)) {
          const parts = text.filter(
            (part) =>
              Boolean(part) &&
              typeof part === 'object' &&
              (part as { type?: string; text?: string }).type === 'text'
          )
            .map((part) => (part as { text?: string }).text ?? '')
            .filter(Boolean);
          if (parts.length > 0) extracted = parts.join('\n\n');
        } else {
          extracted = typeof text === 'string' ? text : '';
        }
        if (!extracted && typeof message.text === 'string') extracted = message.text;
        if (extracted.trim()) return message;
      }
    }
    return null;
  }

  async function fetchGitChangePaths(): Promise<string[]> {
    if (!rootPath) return [];
    try {
      const response = await invoke<{ changes?: Array<{ path?: string; status?: string }> }>(
        'host_git_changes',
        {}
      );
      const unique = new Set<string>();
      for (const change of response?.changes ?? []) {
        const path = typeof change?.path === 'string' ? change.path.trim() : '';
        if (!path || change.status === 'deleted') continue;
        unique.add(path);
      }
      return Array.from(unique);
    } catch {
      return [];
    }
  }

  async function collectAutoContextFiles(): Promise<Array<{ uri: string; name: string }>> {
    const files: Array<{ uri: string; name: string }> = [];
    const seen = new Set<string>();
    const add = (absolutePath: string, displayPath = absolutePath) => {
      if (!absolutePath) return;
      const normalized = absolutePath.replace(/\\/g, '/');
      const encoded = normalized
        .split('/')
        .map((part) => encodeURIComponent(part))
        .join('/');
      const uri = normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
      if (seen.has(uri)) return;
      seen.add(uri);
      files.push({ uri, name: normalized.split('/').pop() || normalized });
    };
    if (autoContext.openTabs) {
      for (const file of editorState.openFiles.values()) {
        if (file.path && file.state !== 'Closed') add(resolveWorkspaceFilePath(file.path));
      }
    }
    if (autoContext.gitChanges) {
      const changed = await fetchGitChangePaths();
      setGitChangePaths(changed);
      for (const path of changed) add(resolveWorkspaceFilePath(path), path);
    }
    return files;
  }

  function seedProfileForCreatedSession(sessionId: string, profile: AgentProfile) {
    setSessionProfiles((current) => ({
      ...current,
      [sessionId]: cloneAgentProfile(profile),
    }));
  }

  async function applyProfileNow(profile: AgentProfile, expectedSessionId: string | null) {
    let state = agentStore.getState();
    if (expectedSessionId && state.activeSessionId !== expectedSessionId) return;
    const targetAgent = profile.agent || 'build';
    if (!expectedSessionId) {
      if (state.selectedAgent !== targetAgent) await setSelectedAgent(targetAgent);
      return;
    }
    const session = state.sessions.find((item) => item.id === expectedSessionId);
    if (state.status.state === 'ready') {
      if (session?.agent !== targetAgent || state.selectedAgent !== targetAgent) {
        await setSelectedAgent(targetAgent);
        if (agentStore.getState().selectedAgent !== targetAgent) return;
      }
    } else if (state.selectedAgent !== targetAgent) {
      await setSelectedAgent(targetAgent);
    }
    const model = cloneModelRef(profile.model);
    if (!model) return;
    state = agentStore.getState();
    if (state.activeSessionId !== expectedSessionId || state.status.state !== 'ready') return;
    const latestSession = state.sessions.find((item) => item.id === expectedSessionId);
    if (!sameModelRef(latestSession?.model, model)) {
      await setSelectedModel(model);
    }
  }

  function applyProfileToSession(profile: AgentProfile): Promise<void> {
    const expectedSessionId = agentStore.getState().activeSessionId;
    const run = profileApplyChainRef.current.then(() =>
      applyProfileNow(profile, expectedSessionId)
    );
    profileApplyChainRef.current = run.catch(() => {});
    return run;
  }

  async function updateActiveProfile(update: Partial<AgentProfile>) {
    const key = activeProfileKey;
    const nextProfile: AgentProfile = {
      agent: update.agent !== undefined ? update.agent : activeProfile.agent,
      model:
        update.model !== undefined
          ? cloneModelRef(update.model)
          : cloneModelRef(activeProfile.model),
    };
    setSessionProfiles((current) => ({
      ...current,
      [key]: nextProfile,
    }));
    await applyProfileToSession(nextProfile);
  }

  async function createSessionForProfile(profile: AgentProfile) {
    const model = cloneModelRef(profile.model);
    pendingNewSessionProfileRef.current = cloneAgentProfile(profile);
    const created = await createSession(profile.agent, model ? { model } : {});
    if (created?.id) {
      pendingNewSessionProfileRef.current = null;
      seedProfileForCreatedSession(created.id, profile);
      lastAppliedProfileSessionRef.current = created.id;
    } else {
      pendingNewSessionProfileRef.current = null;
    }
    return created;
  }

  async function handleSend() {
    const text = composer;
    if (!text.trim() || sending) return;
    if (activeTab === 'btw') {
      if (btwAsking) return;
      const trimmed = text.trim();
      const btwMatch = trimmed.match(/^\/btw(?:\s+([\s\S]*))?$/);
      const question = btwMatch ? (btwMatch[1] ?? '').trim() : trimmed;
      setComposer('');
      setComposerTrigger(null);
      if (!question) {
        focusComposer();
        return;
      }
      setBtwAsking(true);
      try {
        await askBtw(question);
      } finally {
        setBtwAsking(false);
        focusComposer();
      }
      return;
    }
    if (shellMode) {
      setSending(true);
      const result = await runShellCommand(text);
      setSending(false);
      if (result) {
        const shellId = typeof result.id === 'string' ? result.id : undefined;
        setShellResult({
          command: text,
          status: typeof result.status === 'string' ? result.status : undefined,
          id: shellId,
        });
        if (shellId) {
          const outputResponse = await agentApi.getShellOutput(shellId);
          setShellResult({
            command: text,
            status: typeof result.status === 'string' ? result.status : undefined,
            id: shellId,
            output: outputResponse?.data?.output ?? '',
          });
        }
        setComposer('');
      }
      return;
    }
    setSending(true);
    const autoFiles = await collectAutoContextFiles();
    const mergedFiles = [...attachFiles];
    for (const file of autoFiles) {
      if (!mergedFiles.some((existing) => existing.uri === file.uri)) mergedFiles.push(file);
    }
    const extra = {
      files: mergedFiles.map((file) => ({ uri: file.uri, name: file.name })),
      agents: attachAgents.map((name) => ({ name })),
      skills: attachSkills.map((skill) => ({
        id: skill.id ?? skill.name,
        name: skill.name,
      })),
    };
    const hasExtra = mergedFiles.length > 0 || attachAgents.length > 0 || attachSkills.length > 0;
    const clearComposer = () => {
      setComposer('');
      setComposerTrigger(null);
      setAttachFiles([]);
      setAttachAgents([]);
      setAttachSkills([]);
    };
    const slash = text.trim().match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (slash) {
      const name = slash[1];
      const args = slash[2]?.trim() ?? '';
      const builtin = BUILTIN_COMMANDS.find((command) => command.name === name);
      if (builtin) {
        clearComposer();
        setSending(false);
        await executeBuiltin(builtin.name as (typeof BUILTIN_COMMANDS)[number]['name'], args);
        return;
      }
      if (commands.some((command) => command.name === name)) {
        let sessionId = activeSessionId;
        if (!sessionId) {
          const created = await createSessionForProfile(activeProfile);
          sessionId = created?.id ?? null;
        }
        if (!sessionId) {
          setSending(false);
          return;
        }
        const ok = await runCommandOnSession(sessionId, name, args, hasExtra ? extra : undefined);
        if (ok) {
          lastPromptRef.current = { sessionId, text };
          clearComposer();
        }
        setSending(false);
        return;
      }
    }
    if (!agentStore.getState().activeSessionId) {
      const created = await createSessionForProfile(activeProfile);
      if (!created) {
        setSending(false);
        return;
      }
    } else {
      await applyProfileToSession(activeProfile);
    }
    const ok = await sendPrompt(text, hasExtra ? extra : undefined);
    if (ok) {
      lastPromptRef.current = {
        sessionId: agentStore.getState().activeSessionId,
        text,
      };
      clearComposer();
    }
    setSending(false);
  }

  async function handleNewSession() {
    setSessionBusyId('new');
    await createSessionForProfile(activeProfile);
    setSessionBusyId(null);
    setSessionMenuOpen(false);
  }

  function focusComposer() {
    window.requestAnimationFrame(() => composerInputRef.current?.focus());
  }

  async function askBtw(questionArg: string) {
    const question = questionArg.trim();
    if (!question) return;
    setActiveTab('btw');
    let target = activeSessionId ?? agentStore.getState().activeSessionId;
    if (!target) {
      const created = await createSession();
      target = created?.id ?? agentStore.getState().activeSessionId;
    }
    if (!target) return;
    const resolvedTarget = target;
    const id = `btw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setBtwEntries((current) => ({
      ...current,
      [resolvedTarget]: [
        ...(current[resolvedTarget] ?? []),
        { id, question, loading: true, createdAt: Date.now() },
      ],
    }));
    try {
      const result = await generateSideQuestion(question, resolvedTarget);
      setBtwEntries((current) => ({
        ...current,
        [resolvedTarget]: (current[resolvedTarget] ?? []).map((entry) =>
          entry.id === id ? { ...entry, loading: false, answer: result.text } : entry
        ),
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setBtwEntries((current) => ({
        ...current,
        [resolvedTarget]: (current[resolvedTarget] ?? []).map((entry) =>
          entry.id === id ? { ...entry, loading: false, error: message } : entry
        ),
      }));
    }
  }

  function clearBtwChat() {
    if (!activeSessionId) return;
    setBtwEntries((current) => ({ ...current, [activeSessionId]: [] }));
  }

  function handleToggleMessageActions(message: AgentMessage) {
    setSelectedMessageId((current) => (current === message.id ? null : message.id));
  }

  function handleCopyMessage(message: AgentMessage) {
    let text = '';
    if (Array.isArray(message.content)) {
      const parts = message.content.filter(
        (part) =>
          Boolean(part) &&
          typeof part === 'object' &&
          (part as { type?: string; text?: string }).type === 'text'
      )
        .map((part) => (part as { text?: string }).text ?? '')
        .filter(Boolean);
      if (parts.length > 0) text = parts.join('\n\n');
    }
    if (!text && typeof message.text === 'string') text = message.text;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        toastStore.show({
          type: 'success',
          message: 'Copied to clipboard',
          duration: 1500,
        });
      });
    }
    setSelectedMessageId(null);
  }

  async function handleMessageFork(message: AgentMessage) {
    setSelectedMessageId(null);
    if (!activeSessionId) return;
    await forkSession(activeSessionId, message.id);
  }

  async function handleMessageRevert(message: AgentMessage) {
    setSelectedMessageId(null);
    const promptMessage = promptMessageForRevert(message);
    const boundaryId =
      message.type === 'user' || message.role === 'user' ? message.id : (promptMessage?.id ?? message.id);
    const promptText = promptMessage ? messageCopyText(promptMessage) : '';
    const ok = await revertStage(boundaryId);
    if (!ok) return;
    if (promptText.trim()) {
      lastPromptRef.current = { sessionId: activeSessionId, text: promptText };
    }
    setAttachFiles([]);
    setAttachAgents([]);
    setAttachSkills([]);
    setShellMode(false);
    setActiveTab('chat');
    placeComposerText(promptText);
  }

  async function handleSelectModel(model: import('../lib/agent/api').OpenCodeModel, variantOverride?: string) {
    const providerId =
      model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
    const modelId = model.modelID ?? model.id;
    if (!providerId || !modelId) return;
    const variantIds = (model.variants ?? [])
      .map((variant) => variant.id ?? variant.name)
      .filter((value): value is string => Boolean(value));
    const variant =
      variantOverride ??
      (activeModel?.variant && variantIds.includes(activeModel.variant)
        ? activeModel.variant
        : variantIds[0]);
    const ref = {
      providerID: providerId,
      id: modelId,
      ...(variant ? { variant } : {}),
    };
    setModelMenuOpen(false);
    setVariantMenuOpen(false);
    setModelSearch('');
    if (agentStore.getState().activeSessionId) {
      await updateActiveProfile({ model: ref });
      return;
    }
    const nextProfile: AgentProfile = { ...activeProfile, model: ref };
    setSessionProfiles((current) => ({ ...current, [activeProfileKey]: nextProfile }));
    await createSessionForProfile(nextProfile);
  }

  async function handleSelectVariant(variant: string) {
    const providerId =
      activeModel?.providerID ??
      currentModel?.providerID ??
      (currentModel?.id.includes('/') ? currentModel.id.split('/')[0] : '');
    const modelId = activeModel?.id ?? currentModel?.modelID ?? currentModel?.id;
    if (!providerId || !modelId) return;
    const ref = { providerID: providerId, id: modelId, variant };
    setVariantMenuOpen(false);
    setModelMenuOpen(false);
    if (agentStore.getState().activeSessionId) {
      await updateActiveProfile({ model: ref });
      return;
    }
    const nextProfile: AgentProfile = { ...activeProfile, model: ref };
    setSessionProfiles((current) => ({ ...current, [activeProfileKey]: nextProfile }));
    await createSessionForProfile(nextProfile);
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (composerTrigger && (activeTab === 'btw' || !shellMode)) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setComposerTrigger(null);
        return;
      }
      if (composerSuggestions.length > 0) {
        const active =
          composerSuggestions[Math.min(suggestionIndex, composerSuggestions.length - 1)];
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setSuggestionIndex((index) => (index + 1) % composerSuggestions.length);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setSuggestionIndex(
            (index) => (index - 1 + composerSuggestions.length) % composerSuggestions.length
          );
          return;
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && active) {
          event.preventDefault();
          selectComposerSuggestion(active);
          return;
        }
      }
    }
    if (
      event.key === 'ArrowUp' &&
      !shellMode &&
      activeTab !== 'btw' &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      const input = event.currentTarget;
      const start = input.selectionStart ?? composer.length;
      const end = input.selectionEnd ?? composer.length;
      const atStart = start === 0 && end === 0;
      if (start === end && (composer.trim().length === 0 || atStart)) {
        const text = latestUserPromptText();
        if (text) {
          event.preventDefault();
          placeComposerText(text);
          return;
        }
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  async function handleRename(session: AgentSession) {
    const title = await showLocalInputBox('Rename session', {
      value: session.title ?? '',
      placeholder: 'Session title',
    });
    if (title?.trim()) {
      await renameSession(session.id, title.trim());
      setSessionMenuOpen(false);
    }
  }

  async function handleDelete(session: AgentSession) {
    const confirmed = await showConfirmPrompt(
      `Delete session "${session.title ?? session.id}" and its child sessions?`,
      { level: 'warning', confirmLabel: 'Delete', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;
    await deleteSession(session.id);
    setSessionMenuOpen(false);
    toastStore.show({ type: 'success', message: 'Session deleted', duration: 2000 });
  }

  async function handleArchive(session: AgentSession) {
    await archiveSession(session.id, true);
    setSessionMenuOpen(false);
  }

  async function attachFromDialog() {
    try {
      const selected = await openFileDialog({
        multiple: true,
        title: 'Attach files to prompt',
      });
      const paths =
        typeof selected === 'string'
          ? [selected]
          : Array.isArray(selected)
            ? selected.filter((item): item is string => typeof item === 'string')
            : [];
      const next = paths.map((path) => ({
        uri: path.startsWith('file://') ? path : (() => {
          const normalized = path.replace(/\\/g, '/');
          const encoded = normalized.split('/').map((part) => encodeURIComponent(part)).join('/');
          return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
        })(),
        name: path.replace(/\\/g, '/').split('/').pop() || path,
      }));
      setAttachFiles((current) => [
        ...current,
        ...next.filter((item) => !current.some((existing) => existing.uri === item.uri)),
      ]);
    } catch (attachError) {
      toastStore.show({
        type: 'error',
        message: `Failed to attach file: ${
          attachError instanceof Error ? attachError.message : String(attachError)
        }`,
        duration: 3500,
      });
    }
  }

  function addFileAttachment(path: string) {
    const absolute =
      path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
        ? path
        : rootPath
          ? `${rootPath.replace(/[\\/]+$/, '')}/${path.replace(/^[\\/]+/, '')}`
          : path;
    const name = path.replace(/\\/g, '/').split('/').pop() || path;
    const uri = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
      ? path
      : `file:///${absolute.replace(/\\/g, '/').split('/').map((p) => encodeURIComponent(p)).join('/')}`;
    setAttachFiles((current) =>
      current.some((item) => item.uri === uri) ? current : [...current, { uri, name }]
    );
  }

  function detectComposerTrigger(value: string, cursor: number): ComposerTrigger | null {
    const btwActive = activeTab === 'btw';
    if (shellMode && !btwActive) return null;
    const before = value.slice(0, cursor);
    const match = /(^|\s)([/@][^\s]*)$/.exec(before);
    if (!match) return null;
    const token = match[2];
    if (btwActive && token[0] === '@') return null;
    return {
      kind: token[0] === '/' ? 'command' : 'mention',
      query: token.slice(1),
      start: cursor - token.length,
      end: cursor,
    };
  }

  function updateComposerTrigger(value: string, cursor: number) {
    setComposerTrigger(detectComposerTrigger(value, cursor));
  }

  function insertComposerTrigger(symbol: '/' | '@') {
    if (activeTab !== 'btw' && shellMode) return;
    if (activeTab === 'btw' && symbol === '@') return;
    const input = composerInputRef.current;
    const start = input?.selectionStart ?? composer.length;
    const end = input?.selectionEnd ?? composer.length;
    const before = composer.slice(0, start);
    const prefix = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
    const tokenStart = start + prefix.length;
    const insertion = `${prefix}${symbol}`;
    const next = composer.slice(0, start) + insertion + composer.slice(end);
    setComposer(next);
    setComposerTrigger({
      kind: symbol === '/' ? 'command' : 'mention',
      query: '',
      start: tokenStart,
      end: tokenStart + 1,
    });
    setSuggestionIndex(0);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = tokenStart + 1;
      node.setSelectionRange(position, position);
    });
  }

  function replaceComposerRange(start: number, end: number, replacement: string) {
    const next = composer.slice(0, start) + replacement + composer.slice(end);
    setComposer(next);
    setComposerTrigger(null);
    setSuggestionIndex(0);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = start + replacement.length;
      node.setSelectionRange(position, position);
    });
  }

  function selectComposerSuggestion(item: ComposerSuggestion) {
    const trigger = composerTrigger;
    if (!trigger) return;
    if (item.kind === 'builtin') {
      replaceComposerRange(trigger.start, trigger.end, '');
      void executeBuiltin(item.name as (typeof BUILTIN_COMMANDS)[number]['name']);
      return;
    }
    if (item.kind === 'command') {
      replaceComposerRange(trigger.start, trigger.end, `/${item.name} `);
      return;
    }
    if (item.kind === 'agent') {
      setAttachAgents((current) =>
        current.includes(item.name) ? current : [...current, item.name]
      );
      replaceComposerRange(trigger.start, trigger.end, `@${item.name} `);
      return;
    }
    if (item.kind === 'skill') {
      const skill = item.skill;
      if (skill) {
        setAttachSkills((current) =>
          current.some((existing) => existing.name === skill.name) ? current : [...current, skill]
        );
      }
      replaceComposerRange(trigger.start, trigger.end, `@${item.name} `);
      return;
    }
    if (item.kind === 'file' && item.path) {
      addFileAttachment(item.path);
      replaceComposerRange(trigger.start, trigger.end, `@${item.path} `);
    }
  }

  async function executeBuiltin(
    name: (typeof BUILTIN_COMMANDS)[number]['name'],
    args = ''
  ) {
    if (name === 'new') return handleNewSession();
    if (name === 'btw') {
      setActiveTab('btw');
      setComposerTrigger(null);
      if (args.trim()) {
        await askBtw(args.trim());
      }
      focusComposer();
      return;
    }
    if (name === 'compact') return compactSession();
    if (name === 'fork') return void (await forkSession());
    if (name === 'abort') return abortCurrentSession();
    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab: 'overview' });
  }

  const isReady = status.state === 'ready';
  const hasWorkspace = Boolean(rootPath);
  const btwActive = activeTab === 'btw';
  const activeSessionBusy = Boolean(activeSession && isSessionBusy(activeSession));
  const showStopButton = !btwActive && !shellMode && (streaming || sending || activeSessionBusy);
  const modeLabel = agents.find((agent) => agent.id === activeProfile.agent)?.name ?? activeProfile.agent;
  const sessionPermissions = permissions.filter((permission) => {
    const id = permissionSessionId(permission);
    return !id || !activeSessionId || id === activeSessionId;
  });
  const hasRevert = Boolean(activeSession && (activeSession as { revert?: unknown }).revert);
  const resolvedKeys = new Set(
    activeSessionId ? resolvedChangeKeys[activeSessionId] ?? [] : []
  );
  const changeItems = deriveChanges(
    displayMessages,
    sessionPermissions,
    activeSessionId,
    rootPath
  ).filter((item) => !item.sourceKeys.some((key) => resolvedKeys.has(key)));
  const changeTotals = changeItems.reduce(
    (acc, item) => {
      acc.additions += item.additions ?? 0;
      acc.deletions += item.deletions ?? 0;
      return acc;
    },
    { additions: 0, deletions: 0 }
  );
  const hasChangeStats = changeItems.some(
    (item) => item.additions !== undefined || item.deletions !== undefined
  );
  const fallbackContextUsage = deriveContextUsage(displayMessages);
  const activeContextUsage =
    contextUsage && (!activeSessionId || contextUsage.sessionID === activeSessionId)
      ? contextUsage
      : null;
  const usedTokens =
    activeContextUsage?.usedTokens ?? fallbackContextUsage?.total ?? 0;
  const contextLimit =
    activeContextUsage?.limit ?? currentModel?.limit?.context ?? null;
  const contextPercent =
    contextLimit && contextLimit > 0 ? Math.min(100, (usedTokens / contextLimit) * 100) : null;
  const contextPercentLabel =
    contextPercent === null ? 'Limit unavailable' : `${contextPercent.toFixed(1)}% used`;
  const contextHealth =
    contextPercent === null
      ? { label: 'Unknown', tone: 'unknown' }
      : contextPercent >= 90
        ? { label: 'Critical', tone: 'danger' }
        : contextPercent >= 75
          ? { label: 'High', tone: 'warn' }
          : { label: 'Healthy', tone: 'ok' };
  const contextBreakdown = activeContextUsage
    ? `Estimated ${activeContextUsage.estimatedTotal} · Measured ${activeContextUsage.measured} · Compacted ${activeContextUsage.compacted ? 'yes' : 'no'} (${activeContextUsage.compactionCount})`
    : fallbackContextUsage
      ? `Input ${fallbackContextUsage.input} · Output ${fallbackContextUsage.output} · Reasoning ${fallbackContextUsage.reasoning} · Cache read ${fallbackContextUsage.cacheRead} · Cache write ${fallbackContextUsage.cacheWrite}`
      : 'No context usage recorded yet.';
  const visibleChangeItems = changeItems.slice(0, 30);
  const contextFileNames = attachFiles.map((file) => file.name);
  const contextSkillNames = attachSkills.map((skill) => skill.name);
  const pendingRequestCount = sessionPermissions.length + activeForms.length;
  const conversationMessageCount = displayMessages.filter((message) => {
    const type = String(message.type ?? message.role ?? '').toLowerCase();
    return type === 'user' || type === 'assistant' || type === 'model';
  }).length;

  useEffect(() => {
    const popup = suggestionPopupRef.current;
    if (!popup) return;
    const active = popup.querySelector<HTMLElement>('.agent-command-item.active');
    active?.scrollIntoView({ block: 'nearest' });
  }, [
    suggestionIndex,
    composerSuggestions.length,
    composerTrigger?.kind,
    composerTrigger?.query,
  ]);

  function openOpenCodeCenter(tab: string) {
    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab });
  }
  function handleSelectTab(tab: AgentTabId) {
    setActiveTab(tab);
    setComposerTrigger(null);
    if (tab === 'btw') {
      setModelMenuOpen(false);
      setVariantMenuOpen(false);
      setAgentMenuOpen(false);
      setMoreMenuOpen(false);
      focusComposer();
    }
    if (tab === 'context' && autoContext.gitChanges) {
      void fetchGitChangePaths().then(setGitChangePaths);
    }
  }
  function markChangeKeysResolved(keys: string[]) {
    if (!activeSessionId || keys.length === 0) return;
    setResolvedChangeKeys((current) => {
      const existing = current[activeSessionId] ?? [];
      const next = Array.from(new Set([...existing, ...keys]));
      return { ...current, [activeSessionId]: next };
    });
  }
  function markPermissionChangesResolved(permissionId: string) {
    const keys = changeItems
      .filter(
        (item) =>
          item.permissionId === permissionId || item.sourceKeys.includes(`perm:${permissionId}`)
      )
      .flatMap((item) => item.sourceKeys);
    markChangeKeysResolved(keys);
  }
  async function handleAcceptChange(item: ChangeItem) {
    if (resolvingChangeIds.includes(item.id)) return;
    setResolvingChangeIds((current) => [...current, item.id]);
    try {
      if (item.permissionId && item.sessionId) {
        const ok = await respondPermission(item.sessionId, item.permissionId, 'once');
        if (!ok) return;
      }
      markChangeKeysResolved(item.sourceKeys);
    } finally {
      setResolvingChangeIds((current) => current.filter((id) => id !== item.id));
    }
  }
  async function handleRejectChange(item: ChangeItem) {
    if (!item.permissionId || !item.sessionId || resolvingChangeIds.includes(item.id)) return;
    setResolvingChangeIds((current) => [...current, item.id]);
    try {
      const ok = await respondPermission(item.sessionId, item.permissionId, 'reject');
      if (ok) markChangeKeysResolved(item.sourceKeys);
    } finally {
      setResolvingChangeIds((current) => current.filter((id) => id !== item.id));
    }
  }
  async function handleAcceptAllChanges() {
    if (bulkResolving) return;
    const items = changeItems;
    if (items.length === 0 && sessionPermissions.length === 0) return;
    setBulkResolving(true);
    try {
      const succeeded = new Set<string>();
      for (const permission of sessionPermissions) {
        const sessionId = permissionSessionId(permission) || activeSessionId;
        if (!sessionId) continue;
        if (await respondPermission(sessionId, permission.id, 'once')) {
          succeeded.add(permission.id);
        }
      }
      const keys: string[] = [];
      for (const item of items) {
        if (item.permissionId && !succeeded.has(item.permissionId)) continue;
        keys.push(...item.sourceKeys);
      }
      markChangeKeysResolved(keys);
    } finally {
      setBulkResolving(false);
    }
  }
  async function handleRejectAllChanges() {
    if (bulkResolving) return;
    const items = changeItems;
    if (sessionPermissions.length === 0) return;
    setBulkResolving(true);
    try {
      const succeeded = new Set<string>();
      for (const permission of sessionPermissions) {
        const sessionId = permissionSessionId(permission) || activeSessionId;
        if (!sessionId) continue;
        if (await respondPermission(sessionId, permission.id, 'reject')) {
          succeeded.add(permission.id);
        }
      }
      const keys = items
        .filter((item) => item.permissionId && succeeded.has(item.permissionId))
        .flatMap((item) => item.sourceKeys);
      markChangeKeysResolved(keys);
    } finally {
      setBulkResolving(false);
    }
  }
  function handleExplainChanges() {
    const summary =
      visibleChangeItems.length > 0
        ? `Explain these changes:\n${visibleChangeItems.map((item) => `- ${item.path}`).join('\n')}`
        : 'Explain the recent changes in this session.';
    setComposer(summary);
    setActiveTab('chat');
  }
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('forge-agent-auto-context', JSON.stringify(autoContext));
  }, [autoContext]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        RESOLVED_CHANGES_STORAGE_KEY,
        JSON.stringify(resolvedChangeKeys)
      );
    } catch {
      return;
    }
  }, [resolvedChangeKeys]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const persistable: Record<string, AgentProfile> = {};
      for (const [sessionId, profile] of Object.entries(sessionProfiles)) {
        if (sessionId === DRAFT_SESSION_KEY) continue;
        persistable[sessionId] = cloneAgentProfile(profile);
      }
      window.localStorage.setItem(TAB_PROFILES_STORAGE_KEY, JSON.stringify(persistable));
    } catch {
      return;
    }
  }, [sessionProfiles]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('forge-agent-composer-height', String(composerHeight));
    } catch {
      // Ignore storage failures (private mode, quota).
    }
  }, [composerHeight]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: AgentTabId }>).detail;
      const tab = detail?.tab;
      if (tab === 'chat' || tab === 'btw' || tab === 'changes' || tab === 'context') {
        setActiveTab(tab);
      }
    };
    window.addEventListener('mrcode://agent-tab', handler);
    return () => {
      window.removeEventListener('mrcode://agent-tab', handler);
    };
  }, []);

  useEffect(() => {
    return listenHost<{
      action?: string;
      path?: string;
      text?: string;
      languageId?: string;
    }>('host/action', (payload) => {
      const action = payload?.action;
      if (action !== 'add-selection-to-chat' && action !== 'add-file-to-chat') return;
      const path = typeof payload.path === 'string' && payload.path ? payload.path : '';
      setActiveTab('chat');
      setComposerTrigger(null);
      setSuggestionIndex(0);
      if (path) addFileAttachment(path);
      if (
        action === 'add-selection-to-chat' &&
        typeof payload.text === 'string' &&
        payload.text.length > 0
      ) {
        const block = formatSelectionForComposer(path || undefined, payload.text, payload.languageId);
        setComposer((current) => {
          const existing = current.replace(/\s+$/, '');
          return existing ? `${existing}\n\n${block}` : block;
        });
      }
      window.requestAnimationFrame(() => {
        const node = composerInputRef.current;
        if (!node) return;
        node.focus();
        const position = node.value.length;
        node.setSelectionRange(position, position);
      });
    });
  }, [rootPath]);

  useEffect(() => {
    if (!sessionMenuOpen && !modelMenuOpen && !variantMenuOpen && !agentMenuOpen && !moreMenuOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (sessionMenuOpen && !sessionPickerRef.current?.contains(target)) {
        setSessionMenuOpen(false);
      }
      if (modelMenuOpen && !modelPickerRef.current?.contains(target)) {
        setModelMenuOpen(false);
      }
      if (variantMenuOpen && !effortPickerRef.current?.contains(target)) {
        setVariantMenuOpen(false);
      }
      if (agentMenuOpen && !agentPickerRef.current?.contains(target)) {
        setAgentMenuOpen(false);
      }
      if (moreMenuOpen && !moreMenuRef.current?.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [sessionMenuOpen, modelMenuOpen, variantMenuOpen, agentMenuOpen, moreMenuOpen]);

  useEffect(() => {
    if (!composerTrigger) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!composerRootRef.current?.contains(target)) {
        setComposerTrigger(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [composerTrigger]);

  function handleComposerResizePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    composerResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: composerHeight,
    };
  }

  function handleComposerResizePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = composerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = drag.startHeight + (drag.startY - event.clientY);
    setComposerHeight(
      Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, next)))
    );
  }

  function handleComposerResizePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    const drag = composerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    composerResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleComposerResizeKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setComposerHeight((height) =>
        Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, height + 24)))
      );
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setComposerHeight((height) =>
        Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, height - 24)))
      );
    } else if (event.key === 'Home') {
      event.preventDefault();
      setComposerHeight(COMPOSER_HEIGHT_DEFAULT);
    }
  }

  async function openChangeDiff(item: ChangeItem) {
    const absolutePath = item.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(item.path)
      ? item.path
      : rootPath
        ? `${rootPath.replace(/[\\/]+$/, '')}/${item.path.replace(/^[\\/]+/, '')}`
        : item.path;
    const language = languageForPath(item.path);
    let diskContent: string | null = null;
    if (absolutePath) {
      try {
        diskContent = await invoke<string>('host_read_file', { path: absolutePath });
      } catch {
        diskContent = null;
      }
    }
    const hasPatch = Boolean(item.patch && item.patch.trim());
    let originalContent = '';
    let modifiedContent = '';
    if (hasPatch) {
      const parsed = parsePatchToSides(item.patch);
      originalContent = parsed.original ?? '';
      modifiedContent = parsed.modified ?? '';
    }
    if (!hasPatch || (!originalContent && !modifiedContent)) {
      if (diskContent !== null) {
        originalContent = '';
        modifiedContent = diskContent;
      }
    }
    if (!originalContent && !modifiedContent) {
      toastStore.show({
        type: 'info',
        message: 'No file diff available to review yet.',
        duration: 2000,
      });
      return;
    }
    if (absolutePath && diskContent !== null) {
      const openFile = editorState.openFiles.get(absolutePath);
      if (!openFile || !isDocumentDirty(openFile.state)) {
        editorStore.openFile(
          absolutePath,
          diskContent,
          resolveLanguageForFile(absolutePath, language),
          undefined,
          { languageAuto: true }
        );
      }
    }
    showDiff({
      filePath: item.path,
      originalContent,
      modifiedContent,
      language,
    });
  }

  function handleReviewDiff() {
    if (visibleChangeItems.length === 0 && sessionPermissions.length === 0) {
      toastStore.show({
        type: 'info',
        message: 'No file diff available to review yet.',
        duration: 2000,
      });
      return;
    }
    setActiveTab('changes');
    const first = visibleChangeItems[0];
    if (first) void openChangeDiff(first);
  }

  return (
    <div
      className={`agent-view forge-agent${fullscreen ? ' agent-view-fullscreen' : ''}`}
    >
      <AgentSetup
        error={error}
        clearAgentError={clearAgentError}
        status={status}
        detection={detection}
        starting={starting}
        isReady={isReady}
        ensureAgent={ensureAgent}
        startAgent={startAgent}
        openOpenCodeCenter={openOpenCodeCenter}
        openSettings={() => dispatchWindowEvent(WindowEventName.openSettings)}
      />
      {isReady && (
        <>
          <AgentHeader
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            changeCount={changeItems.length}
            sessionMenuOpen={sessionMenuOpen}
            setSessionMenuOpen={setSessionMenuOpen}
            modelMenuOpen={modelMenuOpen}
            setModelMenuOpen={setModelMenuOpen}
            variantMenuOpen={variantMenuOpen}
            setVariantMenuOpen={setVariantMenuOpen}
            agentMenuOpen={agentMenuOpen}
            setAgentMenuOpen={setAgentMenuOpen}
            moreMenuOpen={moreMenuOpen}
            setMoreMenuOpen={setMoreMenuOpen}
            moreMenuRef={moreMenuRef}
            fullscreen={fullscreen}
            setFullscreen={setFullscreen}
            isReady={isReady}
            statusState={status.state}
            starting={starting}
            onNewSession={handleNewSession}
            onStopAgent={stopAgent}
            onEnsureAgent={ensureAgent}
            onRefreshSessions={refreshSessions}
            loadingSessions={loadingSessions}
            onReloadWindow={() =>
              void request('host_reload_window').catch((error) => {
                toastStore.show({
                  type: 'error',
                  message: `Could not reload window: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
                  duration: 4000,
                });
              })}
            openOpenCodeCenter={openOpenCodeCenter}
          />
          <AgentSessionBar
            activeSession={activeSession}
            sessions={sessions}
            activeSessionId={activeSessionId}
            statusState={status.state}
            selectSession={selectSession}
            forkSession={() => void forkSession()}
            hasRevert={hasRevert}
            revertCommit={revertCommit}
            revertClear={revertClear}
            sessionMenuOpen={sessionMenuOpen}
            setSessionMenuOpen={setSessionMenuOpen}
            sessionPickerRef={sessionPickerRef}
            sessionSearch={sessionSearch}
            setSessionSearch={setSessionSearch}
            searchResults={searchResults}
            visibleSessions={visibleSessions}
            loadingSessions={loadingSessions}
            hasMoreSessions={hasMoreSessions}
            loadMoreSessions={loadMoreSessions}
            sessionBusyId={sessionBusyId}
            handleRename={handleRename}
            handleArchive={handleArchive}
            handleDelete={handleDelete}
            onNewSession={handleNewSession}
          />

          {activeTab === 'chat' && (
            <AgentChatPanel
              hasWorkspace={hasWorkspace}
              inbox={inbox}
              cancelInboxItem={cancelInboxItem}
              chatItems={chatItems}
              chatItemKey={chatItemKey}
              activeSessionId={activeSessionId}
              streaming={streaming}
              sessionPermissions={sessionPermissions}
              loadingMessages={loadingMessages}
              messages={messages}
              activeSession={activeSession}
              activeForms={activeForms}
              setActiveForm={setActiveForm}
              onMessageFork={handleMessageFork}
              onMessageRevert={handleMessageRevert}
              onCopyMessage={handleCopyMessage}
              onToggleMessageActions={handleToggleMessageActions}
              selectedMessageId={selectedMessageId}
              shellResult={shellResult}
              setShellResult={setShellResult}
              handleExplainChanges={handleExplainChanges}
              handleReviewDiff={handleReviewDiff}
              onPermissionResolved={markPermissionChangesResolved}
            />
          )}

          {activeTab === 'btw' && <AgentBtwPanel activeBtwEntries={activeBtwEntries} clearBtwChat={clearBtwChat} />}

          {activeTab === 'changes' && (
            <AgentChangesPanel
              changeItems={changeItems}
              visibleChangeItems={visibleChangeItems}
              sessionPermissions={sessionPermissions}
              changeTotals={changeTotals}
              hasChangeStats={hasChangeStats}
              bulkResolving={bulkResolving}
              resolvingChangeIds={resolvingChangeIds}
              handleAcceptChange={handleAcceptChange}
              handleRejectChange={handleRejectChange}
              handleAcceptAllChanges={handleAcceptAllChanges}
              handleRejectAllChanges={handleRejectAllChanges}
              openChangeDiff={openChangeDiff}
            />
          )}

          {activeTab === 'context' && (
            <AgentContextPanel
              usedTokens={usedTokens}
              contextLimit={contextLimit}
              contextPercent={contextPercent}
              contextBreakdown={contextBreakdown}
              contextHealth={contextHealth}
              formatTokenCount={formatTokenCount}
              openFilesSize={editorState.openFiles.size}
              attachFromDialog={attachFromDialog}
              activeSession={activeSession}
              activeSessionId={activeSessionId}
              conversationMessageCount={conversationMessageCount}
              sessionPermissions={sessionPermissions}
              activeForms={activeForms}
              contextFileNames={contextFileNames}
              contextSkillNames={contextSkillNames}
              skills={skills}
              gitChangePaths={gitChangePaths}
              autoContext={autoContext}
              setAutoContext={setAutoContext}
              onSelectTab={handleSelectTab}
            />
          )}

          <AgentComposer
            composer={composer}
            setComposer={setComposer}
            composerHeight={composerHeight}
            setComposerHeight={setComposerHeight}
            sending={sending}
            btwAsking={btwAsking}
            shellMode={shellMode}
            setShellMode={setShellMode}
            attachFiles={attachFiles}
            setAttachFiles={setAttachFiles}
            attachAgents={attachAgents}
            setAttachAgents={setAttachAgents}
            attachSkills={attachSkills}
            setAttachSkills={setAttachSkills}
            skills={skills}
            composerTrigger={composerTrigger}
            suggestionIndex={suggestionIndex}
            setSuggestionIndex={setSuggestionIndex}
            composerSuggestions={composerSuggestions}
            mentionFiles={mentionFiles}
            modelMenuOpen={modelMenuOpen}
            setModelMenuOpen={setModelMenuOpen}
            variantMenuOpen={variantMenuOpen}
            setVariantMenuOpen={setVariantMenuOpen}
            agentMenuOpen={agentMenuOpen}
            setAgentMenuOpen={setAgentMenuOpen}
            filteredModelOptions={filteredModelOptions}
            modelSearch={modelSearch}
            setModelSearch={setModelSearch}
            currentModel={currentModel}
            activeModel={activeModel}
            modelVariants={modelVariants}
            activeVariant={activeVariant}
            agents={agents}
            activeProfile={activeProfile}
            btwActive={btwActive}
            activeTab={activeTab}
            defaultModel={defaultModel}
            usedTokens={usedTokens}
            contextLimit={contextLimit}
            contextPercent={contextPercent}
            contextBreakdown={contextBreakdown}
            contextHealth={contextHealth}
            activeSessionId={activeSessionId}
            showStopButton={showStopButton}
            modeLabel={modeLabel}
            onSelectTab={handleSelectTab}
            composerInputRef={composerInputRef}
            modelPickerRef={modelPickerRef}
            effortPickerRef={effortPickerRef}
            agentPickerRef={agentPickerRef}
            onChange={updateComposerTrigger}
            onSelect={updateComposerTrigger}
            onKeyDown={handleComposerKeyDown}
            onSend={handleSend}
            onResizePointerDown={handleComposerResizePointerDown}
            onResizePointerMove={handleComposerResizePointerMove}
            onResizePointerEnd={handleComposerResizePointerEnd}
            onResizeDoubleClick={() => setComposerHeight(COMPOSER_HEIGHT_DEFAULT)}
            onResizeKeyDown={handleComposerResizeKeyDown}
            insertComposerTrigger={insertComposerTrigger}
            attachFromDialog={attachFromDialog}
            focusComposer={focusComposer}
            selectComposerSuggestion={selectComposerSuggestion}
            onSelectModel={handleSelectModel}
            onSelectVariant={handleSelectVariant}
            onAgentChange={(agentId) => void updateActiveProfile({ agent: agentId })}
            updateActiveProfile={updateActiveProfile}
            openOpenCodeCenter={openOpenCodeCenter}
            abortCurrentSession={abortCurrentSession}
            compactSession={compactSession}
            forkSession={forkSession}
          />

          <div ref={composerRootRef} />
        </>
      )}

      {activeForm && (
        <FormModal key={activeForm.id} form={activeForm} onClose={() => setActiveForm(null)} />
      )}
    </div>
  );
}
