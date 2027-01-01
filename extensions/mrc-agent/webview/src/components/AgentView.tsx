'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { invoke, open as openFileDialog } from '../lib/tauri';
import { bootstrapConfig, listenHost, request } from '../vscode';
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
  updateAgentStore,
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
  AgentHelpPanel,
  AgentSetup,
  AgentSessionBar,
  AgentTodosPanel,
  FormModal,
} from './agent';
import {
  AGENT_ACTION_FALLBACK_COMMANDS,
  BUILTIN_COMMANDS,
  type AgentActionPayload,
  type AgentProfile,
  type BtwEntry,
  type ChatItem,
  type ComposerAttachment,
  type ComposerMentionEntry,
  type ComposerSuggestion,
  type ComposerTrigger,
  buildChatItems,
  buildFileAttachment,
  cloneAgentProfile,
  cloneModelRef,
  DRAFT_SESSION_KEY,
  extractSearchEntry,
  fileNameFromPath,
  formatAgentActionComposerPrompt,
  formatSelectionForComposer,
  formatTerminalReference,
  hasTerminalMention,
  insertWorkflowCommandText,
  replaceTerminalMentions,
  type TerminalComposerSnapshot,
  isSessionBusy,
  messageCopyText,
  messageHasRunningBackground,
  messageRetryError,
  messageRole,
  modelRefFromOpenCodeModel,
  shouldOfferPlanContinue,
  shouldShowRetryAction,
  normalizeStoredProfile,
  readStoredTabProfiles,
  sameModelRef,
} from './agent/helpers';
import {
  deriveChanges,
  deriveContextUsage,
  deriveSessionCost,
  deriveTodos,
  formatCost,
  formatTokenCount,
  type AgentTabId,
  type ChangeItem,
} from './agent/projections';
import { useAgentBtw } from './agent/useAgentBtw';
import { useComposerResize } from './agent/useComposerResize';
import { useResolvedChanges } from './agent/useResolvedChanges';
import { useChangeActions } from './agent/useChangeActions';
import { useGitChanges } from './agent/useGitChanges';
import { useSessionProfiles } from './agent/useSessionProfiles';
import { cycleAgentId } from './agent/agentProfiles';
import {
  readComposerDraft,
  removeComposerDraft,
  writeComposerDraft,
} from './agent/composerDrafts';
import { resolveAgentAccent, type AgentThemeMode } from './agent/agentColor';
import {
  latestUserPromptText as findLatestUserPromptText,
  promptMessageForRevert as findPromptMessageForRevert,
  resolveWorkspaceFilePath as resolveWorkspaceFile,
  RESOLVED_CHANGES_STORAGE_KEY,
} from './agent/viewHelpers';
import './AgentView.css';

function detectWebviewThemeMode(): AgentThemeMode {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 'dark';
  const rootClasses = document.documentElement.classList;
  const bodyClasses = document.body.classList;
  const hasClass = (name: string) => rootClasses.contains(name) || bodyClasses.contains(name);
  if (
    hasClass('theme-light') ||
    hasClass('vscode-light') ||
    hasClass('vscode-high-contrast-light')
  ) {
    return 'light';
  }
  if (
    hasClass('theme-dark') ||
    hasClass('vscode-dark') ||
    hasClass('vscode-high-contrast')
  ) {
    return 'dark';
  }
  const background = window.getComputedStyle(document.body).backgroundColor;
  const channels = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(background);
  if (!channels) return 'dark';
  const luminance =
    0.299 * Number(channels[1]) +
    0.587 * Number(channels[2]) +
    0.114 * Number(channels[3]);
  return luminance > 160 ? 'light' : 'dark';
}

export default function AgentView({ initialFullscreen = false }: { initialFullscreen?: boolean } = {}) {
  const status = useStoreSelector(agentStore, (s) => s.status);
  const detection = useStoreSelector(agentStore, (s) => s.detection);
  const sessions = useStoreSelector(agentStore, (s) => s.sessions);
  const activeSessionId = useStoreSelector(agentStore, (s) => s.activeSessionId);
  const messages = useStoreSelector(agentStore, (s) => s.messages);
  const permissions = useStoreSelector(agentStore, (s) => s.permissions);
  const permissionResolutions = useStoreSelector(agentStore, (s) => s.permissionResolutions);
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
  const sessionRecovery = useStoreSelector(agentStore, (s) => s.sessionRecovery);
  const storeRootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const rootPath = storeRootPath ?? status.workspace ?? null;
  const contextUsage = useStoreSelector(agentStore, (s) => s.contextUsage);
  const editorState = useStoreValue(editorStore);
  const binaryPath = useStoreSelector(settingsStore, (s) => s.agent?.binaryPath ?? '');
  const yoloEnabled = useStoreSelector(settingsStore, (s) => s.agent?.autoApprove?.yolo ?? false);
  const isolateAgentProfiles = useStoreSelector(
    settingsStore,
    (s) => s.agent?.isolateAgentProfiles ?? false
  );
  const agentProfiles = useStoreSelector(settingsStore, (s) => s.agent?.agentProfiles ?? {});

  const [composer, setComposer] = useState('');
  const {
    composerHeight,
    setComposerHeight,
    handleComposerResizePointerDown,
    handleComposerResizePointerMove,
    handleComposerResizePointerEnd,
    handleComposerResizeKeyDown,
    resetComposerHeight,
  } = useComposerResize();
  const [sending, setSending] = useState(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [searchResults, setSearchResults] = useState<AgentSession[] | null>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [variantMenuOpen, setVariantMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [composerTrigger, setComposerTrigger] = useState<ComposerTrigger | null>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [mentionFiles, setMentionFiles] = useState<ComposerMentionEntry[]>([]);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastPromptRef = useRef<{ sessionId: string | null; text: string }>({
    sessionId: null,
    text: '',
  });
  const sendAttemptRef = useRef(0);
  const suggestionPopupRef = useRef<HTMLDivElement | null>(null);
  const sessionPickerRef = useRef<HTMLDivElement | null>(null);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const effortPickerRef = useRef<HTMLDivElement | null>(null);
  const agentPickerRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const draftHydratedRef = useRef<string | null>(null);
  const draftKeyRef = useRef<string | null>(null);
  const [attachFiles, setAttachFiles] = useState<ComposerAttachment[]>([]);
  const [attachAgents, setAttachAgents] = useState<string[]>([]);
  const [attachSkills, setAttachSkills] = useState<import('../lib/agent/api').OpenCodeSkill[]>([]);
  const [skills, setSkills] = useState<import('../lib/agent/api').OpenCodeSkill[]>([]);
  const skillsRef = useRef<import('../lib/agent/api').OpenCodeSkill[]>([]);
  useEffect(() => {
    skillsRef.current = skills;
  }, [skills]);
  const [shellMode, setShellMode] = useState(false);
  const [shellResult, setShellResult] = useState<{
    command: string;
    status?: string;
    output?: string;
    id?: string;
  } | null>(null);
  const [activeForm, setActiveForm] = useState<import('../lib/agent/api').AgentForm | null>(null);
  const btwListRef = useRef<HTMLDivElement | null>(null);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(Boolean(initialFullscreen));
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AgentTabId>('chat');
  const [autoContext, setAutoContext] = useState(() => {
    if (typeof window === 'undefined') return { openTabs: false, gitChanges: false };
    try {
      const raw = window.localStorage.getItem('forge-agent-auto-context-v2');
      if (!raw) return { openTabs: false, gitChanges: false };
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        openTabs: parsed.openTabs === true,
        gitChanges: parsed.gitChanges === true,
      };
    } catch {
      return { openTabs: false, gitChanges: false };
    }
  });
  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    const source = `${rootPath ?? ''}::${key}`;
    if (draftHydratedRef.current !== source) return;
    writeComposerDraft(rootPath, key, {
      text: composer,
      shellMode,
      attachFiles,
      attachAgents,
      attachSkills,
    });
  }, [composer, shellMode, attachFiles, attachAgents, attachSkills, activeSessionId, rootPath]);

  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    const source = `${rootPath ?? ''}::${key}`;
    if (draftHydratedRef.current === source) return;
    const draft = readComposerDraft(rootPath, key);
    draftHydratedRef.current = source;
    draftKeyRef.current = key;
    setComposer(draft?.text ?? '');
    setShellMode(draft?.shellMode ?? false);
    setAttachFiles(draft?.attachFiles ?? []);
    setAttachAgents(draft?.attachAgents ?? []);
    setAttachSkills(draft?.attachSkills ?? []);
    setComposerTrigger(null);
    setSuggestionIndex(0);
  }, [activeSessionId, rootPath]);

  useEffect(() => {
    setSelectedMessageId(null);
  }, [activeSessionId]);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  );
  const {
    sessionProfiles,
    setSessionProfiles,
    activeProfileKey,
    activeProfile,
    activeModel,
    applyProfileToSession,
    updateActiveProfile,
    createSessionForProfile,
    rememberAgentModel,
  } = useSessionProfiles({
    activeSessionId,
    activeSession,
    selectedAgent,
    defaultModel,
    agents,
    isolateAgentProfiles,
    agentProfiles,
  });
  const { gitChangePaths, setGitChangePaths, fetchGitChangePaths } = useGitChanges(
    rootPath,
    activeTab,
    autoContext.gitChanges
  );
  const { btwEntries, btwAsking, askBtw, clearBtwChat, askAgent, setAskAgent } = useAgentBtw(
    activeSessionId,
    setActiveTab
  );
  const { resolvedChangeKeys, markChangeKeysResolved } = useResolvedChanges(activeSessionId);

  function setFullscreenMode(value: React.SetStateAction<boolean>) {
    const next = typeof value === 'function' ? value(fullscreen) : value;
    if (bootstrapConfig.fullscreen) {
      if (!next) {
        void request('host_close_agent_fullscreen').catch(() => setFullscreen(false));
        return;
      }
      setFullscreen(true);
      return;
    }
    if (!next) {
      setFullscreen(false);
      return;
    }
    void request('host_open_agent_fullscreen').catch(() => setFullscreen(true));
  }

  useEffect(() => {
    if (!fullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setFullscreenMode(false);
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
    const mentionTerminal: ComposerSuggestion[] =
      matches('terminal') || matches('live terminal output')
        ? [
            {
              key: 'terminal',
              group: 'Actions',
              kind: 'terminal',
              name: 'terminal',
              label: '@terminal',
              description:
                'Include the latest output of the active terminal when the message is sent',
            },
          ]
        : [];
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
    const mentionFileItems = mentionFiles.map<ComposerSuggestion>((entry) => {
      const name = fileNameFromPath(entry.path);
      return {
        key: `${entry.directory ? 'folder' : 'file'}:${entry.path}`,
        group: entry.directory ? 'Folders' : 'Files',
        kind: entry.directory ? 'directory' : 'file',
        name,
        label: entry.directory ? `${name}/` : name,
        description: entry.path,
        path: entry.path,
      };
    });
    return [...mentionTerminal, ...mentionAgents, ...mentionSkills, ...mentionFileItems];
  }, [composerTrigger, shellMode, activeTab, commands, agents, skills, mentionFiles]);

  useEffect(() => {
    void ensureAgent();
  }, [rootPath, binaryPath]);

  useEffect(() => {
    if (status.state !== 'ready') return;
    let cancelled = false;
    void listSkills(rootPath).then((items) => {
      if (!cancelled) setSkills(items);
    });
    return () => {
      cancelled = true;
    };
  }, [status.state, rootPath]);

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
        void Promise.all([
          searchAgentFiles(mentionQuery, 'directory'),
          searchAgentFiles(mentionQuery, 'file'),
        ])
          .then(([directories, files]) => {
            if (cancelled) return;
            const entries = [
              ...directories.map((item) => extractSearchEntry(item, true)),
              ...files.map((item) => extractSearchEntry(item, false)),
            ].filter((entry): entry is ComposerMentionEntry => Boolean(entry));
            setMentionFiles(entries.slice(0, 20));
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
        if (file.path && file.state !== 'Closed') add(resolveWorkspaceFile(file.path, rootPath));
      }
    }
    if (autoContext.gitChanges) {
      const changed = await fetchGitChangePaths();
      setGitChangePaths(changed);
      for (const path of changed) add(resolveWorkspaceFile(path, rootPath), path);
    }
    return files;
  }






  async function stopCurrentSession() {
    sendAttemptRef.current += 1;
    setSending(false);
    await abortCurrentSession();
  }

  async function handleSend() {
    const text = composer;
    let outboundText = text;
    const draftKeyAtStart = draftKeyRef.current;
    if (!text.trim() || sending || btwAsking) return;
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
      await askBtw(question);
      focusComposer();
      return;
    }
    const attempt = ++sendAttemptRef.current;
    const isCancelled = () => sendAttemptRef.current !== attempt;
    setSending(true);
    try {
      if (shellMode) {
        const result = await runShellCommand(text);
        if (isCancelled()) return;
        if (result) {
          const shellId = typeof result.id === 'string' ? result.id : undefined;
          setShellResult({
            command: text,
            status: typeof result.status === 'string' ? result.status : undefined,
            id: shellId,
          });
          if (shellId) {
            const outputResponse = await agentApi.getShellOutput(shellId);
            if (isCancelled()) return;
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
      const autoFiles = await collectAutoContextFiles();
      if (isCancelled()) return;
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
        const keys = new Set<string>();
        if (draftKeyAtStart) keys.add(draftKeyAtStart);
        if (draftKeyRef.current) keys.add(draftKeyRef.current);
        for (const key of keys) removeComposerDraft(rootPath, key);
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
          if (builtin.name === 'terminal') {
            if (!args) {
              const resolved = await resolveTerminalMentionsInText('@terminal');
              if (resolved === null) return;
              clearComposer();
              placeComposerText(resolved);
              return;
            }
            const rawTerminalPrompt = hasTerminalMention(args)
              ? args
              : `${args}\n\n@terminal`;
            const resolved = await resolveTerminalMentionsInText(rawTerminalPrompt);
            if (resolved === null) return;
            outboundText = resolved;
          } else {
            clearComposer();
            await executeBuiltin(builtin.name as (typeof BUILTIN_COMMANDS)[number]['name'], args);
            return;
          }
        }
        if (!builtin && commands.some((command) => command.name === name)) {
          const resolvedArgs = await resolveTerminalMentionsInText(args);
          if (resolvedArgs === null) return;
          let sessionId = activeSessionId;
          if (!sessionId) {
            const created = await createSessionForProfile(activeProfile);
            if (isCancelled()) return;
            sessionId = created?.id ?? null;
          }
          if (!sessionId) return;
          const ok = await runCommandOnSession(
            sessionId,
            name,
            resolvedArgs,
            hasExtra ? extra : undefined
          );
          if (ok && !isCancelled()) {
            lastPromptRef.current = { sessionId, text };
            clearComposer();
          }
          return;
        }
        const fallbackInstruction = builtin ? undefined : AGENT_ACTION_FALLBACK_COMMANDS[name];
        if (fallbackInstruction) {
          const resolvedArgs = await resolveTerminalMentionsInText(args);
          if (resolvedArgs === null) return;
          let sessionId = activeSessionId;
          if (!sessionId) {
            const created = await createSessionForProfile(activeProfile);
            if (isCancelled()) return;
            sessionId = created?.id ?? null;
          } else {
            await applyProfileToSession(activeProfile);
            if (isCancelled()) return;
          }
          if (!sessionId) return;
          const fallbackText = resolvedArgs
            ? `${fallbackInstruction}\n\n${resolvedArgs}`
            : fallbackInstruction;
          const ok = await sendPrompt(
            fallbackText,
            hasExtra ? extra : undefined,
            { sessionId }
          );
          if (ok && !isCancelled()) {
            lastPromptRef.current = { sessionId, text };
            clearComposer();
          }
          return;
        }
      }
      const resolvedOutboundText = await resolveTerminalMentionsInText(outboundText);
      if (resolvedOutboundText === null) return;
      outboundText = resolvedOutboundText;
      if (!agentStore.getState().activeSessionId) {
        const created = await createSessionForProfile(activeProfile);
        if (isCancelled() || !created) return;
      } else {
        await applyProfileToSession(activeProfile);
        if (isCancelled()) return;
      }
      if (isCancelled()) return;
      const ok = await sendPrompt(outboundText, hasExtra ? extra : undefined);
      if (ok && !isCancelled()) {
        lastPromptRef.current = {
          sessionId: agentStore.getState().activeSessionId,
          text: outboundText,
        };
        clearComposer();
      }
    } catch (error) {
      updateAgentStore((state) => {
        state.error = error instanceof Error ? error.message : String(error);
      });
    } finally {
      if (!isCancelled()) setSending(false);
    }
  }
  async function handleRetryActiveSession() {
    if (sending || streaming || activeSessionBusy) return;
    const sessionId = agentStore.getState().activeSessionId;
    if (!sessionId) return;
    setSending(true);
    try {
      await applyProfileToSession(activeProfile);
      if (agentStore.getState().activeSessionId !== sessionId) return;
      const ok = await sendPrompt('Continue', undefined, { sessionId });
      if (ok) {
        lastPromptRef.current = { sessionId, text: 'Continue' };
      }
    } finally {
      setSending(false);
    }
  }

  async function handlePlanContinue() {
    if (sending || streaming || activeSessionBusy) return;
    const sessionId = agentStore.getState().activeSessionId;
    if (!sessionId) return;
    setSending(true);
    try {
      await updateActiveProfile({ agent: 'build' });
      const state = agentStore.getState();
      const session = state.sessions.find((item) => item.id === sessionId);
      if (!session || session.agent !== 'build') return;
      const ok = await sendPrompt('Continue', undefined, { sessionId });
      if (ok) {
        lastPromptRef.current = { sessionId, text: 'Continue' };
      }
    } finally {
      setSending(false);
    }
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
    const promptMessage = findPromptMessageForRevert(message, displayMessages);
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
    rememberAgentModel(activeProfile.agent, ref);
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
    rememberAgentModel(activeProfile.agent, ref);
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
        const text = findLatestUserPromptText(displayMessages, lastPromptRef.current, activeSessionId);
        if (text) {
          event.preventDefault();
          placeComposerText(text);
          return;
        }
      }
    }
    if (event.key === 'Escape' && showStopButton) {
      event.preventDefault();
      event.stopPropagation();
      void stopCurrentSession();
      return;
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
      const next = paths
        .map((path) => {
          if (path.startsWith('file://')) {
            return { uri: path, name: fileNameFromPath(path) };
          }
          return buildFileAttachment(path, rootPath);
        })
        .filter((item): item is ComposerAttachment => Boolean(item));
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

  async function fetchTerminalSnapshot(maxLines = 200): Promise<TerminalComposerSnapshot> {
    try {
      const snapshot = await request<TerminalComposerSnapshot>('host_read_terminal', {
        maxLines,
        includeSelection: true,
      });
      return snapshot ?? {
        available: false,
        error: 'No terminal response was returned by the host.',
      };
    } catch (terminalError) {
      return {
        available: false,
        error:
          terminalError instanceof Error
            ? terminalError.message
            : String(terminalError),
      };
    }
  }

  async function resolveTerminalMentionsInText(value: string): Promise<string | null> {
    if (!hasTerminalMention(value)) return value;
    const snapshot = await fetchTerminalSnapshot();
    const reference = formatTerminalReference(snapshot);
    if (!reference) {
      toastStore.show({
        type: 'info',
        message: snapshot.error || 'No terminal output is available yet.',
        duration: 5000,
      });
      return null;
    }
    return replaceTerminalMentions(value, reference);
  }

  async function addTerminalOutputToComposer(
    replaceRange?: { start: number; end: number }
  ): Promise<boolean> {
    const snapshot = await fetchTerminalSnapshot();
    if (!snapshot.available) {
      toastStore.show({
        type: 'info',
        message: snapshot.error || 'No terminal is open yet.',
        duration: 5000,
      });
      return false;
    }
    setActiveTab('chat');
    setShellMode(false);
    setComposerTrigger(null);
    setSuggestionIndex(0);
    setComposer((current) => {
      if (replaceRange) {
        const start = Math.max(0, Math.min(replaceRange.start, current.length));
        const end = Math.max(start, Math.min(replaceRange.end, current.length));
        const before = current.slice(0, start).replace(/\s+$/, '');
        const after = current.slice(end).replace(/^\s+/, '');
        return [before, '@terminal', after].filter((part) => part.trim()).join(' ') + ' ';
      }
      const existing = current.replace(/\s+$/, '');
      return existing ? `${existing} @terminal` : '@terminal';
    });
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = node.value.length;
      node.setSelectionRange(position, position);
    });
    return true;
  }

  function addFileAttachment(path: string, options?: { directory?: boolean }) {
    const attachment = buildFileAttachment(path, rootPath, options);
    if (!attachment) return;
    setAttachFiles((current) =>
      current.some((item) => item.uri === attachment.uri) ? current : [...current, attachment]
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

  function insertWorkflowCommand(command: string) {
    setActiveTab('chat');
    setShellMode(false);
    setComposerTrigger(null);
    setSuggestionIndex(0);
    const input = composerInputRef.current;
    const inserted = insertWorkflowCommandText(
      composer,
      command,
      input?.selectionStart,
      input?.selectionEnd
    );
    setComposer(inserted.text);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      node.setSelectionRange(inserted.cursor, inserted.cursor);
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
      if (item.name === 'terminal') {
        setComposerTrigger(null);
        setSuggestionIndex(0);
        void addTerminalOutputToComposer({ start: trigger.start, end: trigger.end });
        return;
      }
      replaceComposerRange(trigger.start, trigger.end, '');
      void executeBuiltin(item.name as (typeof BUILTIN_COMMANDS)[number]['name']);
      return;
    }
    if (item.kind === 'command') {
      replaceComposerRange(trigger.start, trigger.end, `/${item.name} `);
      return;
    }
    if (item.kind === 'terminal') {
      replaceComposerRange(trigger.start, trigger.end, '@terminal ');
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
    if ((item.kind === 'file' || item.kind === 'directory') && item.path) {
      addFileAttachment(item.path, { directory: item.kind === 'directory' });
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
    if (name === 'terminal') {
      setComposerTrigger(null);
      await addTerminalOutputToComposer();
      return;
    }
    if (name === 'compact') return compactSession();
    if (name === 'fork') return void (await forkSession());
    if (name === 'abort') return stopCurrentSession();
    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab: 'overview' });
  }

  const isReady = status.state === 'ready';
  const hasWorkspace = Boolean(rootPath);
  const btwActive = activeTab === 'btw';
  const activeSessionBusy = Boolean(activeSession && isSessionBusy(activeSession));
  const showStopButton = !btwActive && !shellMode && (streaming || sending || activeSessionBusy);
  const conversationMessages = displayMessages.filter((message) => {
    const type = String(message.type ?? message.role ?? '').toLowerCase();
    return type === 'user' || type === 'assistant' || type === 'model';
  });
  const lastConversationMessage = conversationMessages[conversationMessages.length - 1];
  const lastAssistantMessage = [...conversationMessages]
    .reverse()
    .find((message) => messageRole(message) === 'assistant');
  const lastConversationRole = lastConversationMessage
    ? messageRole(lastConversationMessage)
    : null;
  const recoveryReason = activeSessionId ? sessionRecovery[activeSessionId] : undefined;
  const showRetryAction =
    !btwActive &&
    shouldShowRetryAction({
      activeSessionId,
      streaming,
      sending,
      sessionBusy: activeSessionBusy,
      recoveryReason,
      hasRetryError: Boolean(lastAssistantMessage && messageRetryError(lastAssistantMessage)),
      lastConversationRole,
    });
  const showPlanContinue =
    activeTab === 'chat' &&
    shouldOfferPlanContinue({
      hasActiveSession: Boolean(activeSessionId),
      agentId: activeProfile.agent,
      streaming,
      sending,
      sessionBusy: activeSessionBusy,
      hasAssistantText: Boolean(
        lastAssistantMessage && messageCopyText(lastAssistantMessage).trim()
      ),
    });
  const effectiveAgentId = btwActive ? askAgent ?? activeProfile.agent : activeProfile.agent;
  const activeAgent = agents.find((agent) => agent.id === effectiveAgentId);
  const modeLabel = activeAgent?.name ?? effectiveAgentId;
  const agentThemeMode = detectWebviewThemeMode();
  const activeAgentColor = useMemo(
    () => resolveAgentAccent(effectiveAgentId, agents, agentThemeMode),
    [effectiveAgentId, agents, agentThemeMode]
  );

  useEffect(() => {
    if (!isReady) return;
    const handleCycleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.defaultPrevented || event.isComposing) return;
      if (activeForm) return;
      if (composerTrigger && composerSuggestions.length > 0) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const isComposer = target === composerInputRef.current;
      if (
        !isComposer &&
        target?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }
      const currentAgentId = btwActive ? askAgent ?? activeProfile.agent : activeProfile.agent;
      const nextAgent = cycleAgentId(agents, currentAgentId, event.shiftKey ? -1 : 1);
      if (!nextAgent || nextAgent === currentAgentId) return;
      event.preventDefault();
      event.stopPropagation();
      setSessionMenuOpen(false);
      setModelMenuOpen(false);
      setVariantMenuOpen(false);
      setAgentMenuOpen(false);
      setMoreMenuOpen(false);
      setComposerTrigger(null);
      if (btwActive) setAskAgent(nextAgent);
      else void updateActiveProfile({ agent: nextAgent });
    };
    window.addEventListener('keydown', handleCycleKey, true);
    return () => window.removeEventListener('keydown', handleCycleKey, true);
  }, [
    isReady,
    btwActive,
    askAgent,
    setAskAgent,
    activeForm,
    composerTrigger,
    composerSuggestions.length,
    agents,
    activeProfile.agent,
    updateActiveProfile,
  ]);
  const sessionPermissions = permissions.filter((permission) => {
    const id = permissionSessionId(permission);
    return !id || !activeSessionId || id === activeSessionId;
  });
  const sessionPermissionResolutions = permissionResolutions.filter((entry) => {
    if (sessionPermissions.some((permission) => permission.id === entry.permission.id)) return false;
    const id = permissionSessionId(entry.permission);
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
  const todos = useMemo(() => deriveTodos(displayMessages), [displayMessages]);
  const changeTotals = changeItems.reduce(
    (acc, item) => {
      acc.additions += item.additions ?? 0;
      acc.deletions += item.deletions ?? 0;
      return acc;
    },
    { additions: 0, deletions: 0 }
  );
  const {
    resolvingChangeIds,
    bulkResolving,
    markPermissionChangesResolved,
    handleAcceptChange,
    handleRejectChange,
    handleAcceptAllChanges,
    handleRejectAllChanges,
  } = useChangeActions({
    activeSessionId,
    changeItems,
    sessionPermissions,
    markChangeKeysResolved,
  });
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
  const sessionCost = useMemo(
    () => deriveSessionCost(displayMessages, models, activeSession),
    [displayMessages, models, activeSession]
  );
  const contextBreakdownBase = activeContextUsage
    ? `Estimated ${activeContextUsage.estimatedTotal} · Measured ${activeContextUsage.measured} · Compacted ${activeContextUsage.compacted ? 'yes' : 'no'} (${activeContextUsage.compactionCount})`
    : fallbackContextUsage
      ? `Input ${fallbackContextUsage.input} · Output ${fallbackContextUsage.output} · Reasoning ${fallbackContextUsage.reasoning} · Cache read ${fallbackContextUsage.cacheRead} · Cache write ${fallbackContextUsage.cacheWrite}`
      : 'No context usage recorded yet.';
  const contextBreakdown = `${contextBreakdownBase} · Estimated cost ${formatCost(sessionCost)}`;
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
    window.localStorage.setItem('forge-agent-auto-context-v2', JSON.stringify(autoContext));
  }, [autoContext]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: AgentTabId }>).detail;
      const tab = detail?.tab;
      if (
        tab === 'chat' ||
        tab === 'btw' ||
        tab === 'changes' ||
        tab === 'context' ||
        tab === 'todos' ||
        tab === 'help'
      ) {
        setActiveTab(tab);
      }
    };
    window.addEventListener('mrcode://agent-tab', handler);
    return () => {
      window.removeEventListener('mrcode://agent-tab', handler);
    };
  }, []);

  useEffect(() => {
    return listenHost<AgentActionPayload>('host/action', (payload) => {
      const action = payload?.action;
      const isChatAdd =
        action === 'add-selection-to-chat' ||
        action === 'add-file-to-chat' ||
        action === 'add-terminal-to-chat';
      const isAgentAction =
        action === 'fix' ||
        action === 'explain' ||
        action === 'review' ||
        action === 'refactor' ||
        action === 'debug' ||
        action === 'deep-plan';
      if (!isChatAdd && !isAgentAction) return;
      const path = typeof payload.path === 'string' && payload.path ? payload.path : '';
      setActiveTab('chat');
      setComposerTrigger(null);
      setSuggestionIndex(0);
      if (action === 'add-terminal-to-chat') {
        if (payload.terminal?.available) {
          setShellMode(false);
          setComposer((current) => {
            const existing = current.replace(/\s+$/, '');
            return existing ? `${existing} @terminal` : '@terminal';
          });
        } else if (payload.terminal?.error) {
          toastStore.show({
            type: 'info',
            message: payload.terminal.error,
            duration: 5000,
          });
        }
        window.requestAnimationFrame(() => {
          const node = composerInputRef.current;
          if (!node) return;
          node.focus();
          const position = node.value.length;
          node.setSelectionRange(position, position);
        });
        return;
      }
      if (path) addFileAttachment(path);
      if (isAgentAction) {
        const prompt = formatAgentActionComposerPrompt(payload);
        setComposer((current) => {
          const existing = current.trim();
          return existing ? `${prompt}\n\n${existing}` : prompt;
        });
        const skillId = typeof payload.skill === 'string' ? payload.skill : '';
        if (skillId) {
          const matched = skillsRef.current.find(
            (skill) =>
              (skill.id ?? skill.name) === skillId ||
              skill.name === skillId ||
              (typeof skill.path === 'string' &&
                skill.path.replace(/\\/g, '/').includes(`/${skillId}/`))
          );
          if (matched) {
            setAttachSkills((current) =>
              current.some(
                (skill) => (skill.id ?? skill.name) === (matched.id ?? matched.name)
              )
                ? current
                : [...current, matched]
            );
          }
        }
      } else if (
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
    const patch = item.patch?.trim() ?? '';
    const hasPatch = patch.length > 0;
    let originalContent = '';
    let modifiedContent = '';
    if (hasPatch) {
      const parsed = parsePatchToSides(patch);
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
        binaryPath={binaryPath}
      />
      {isReady && (
        <>
          <AgentHeader
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            changeCount={changeItems.length}
            todoCount={todos.length}
            todoActiveCount={todos.filter((item) => item.status === 'in_progress' || item.status === 'pending').length}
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
            yoloEnabled={yoloEnabled}
            setFullscreen={setFullscreenMode}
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
              resolvedPermissions={sessionPermissionResolutions}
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
              todos={todos}
              onOpenTodos={() => handleSelectTab('todos')}
              showRetryAction={showRetryAction}
              onRetry={() => void handleRetryActiveSession()}
              showPlanContinue={showPlanContinue}
              onPlanContinue={() => void handlePlanContinue()}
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
              sessionCost={sessionCost}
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

          {activeTab === 'todos' && <AgentTodosPanel todos={todos} />}

          {activeTab === 'help' && <AgentHelpPanel />}

          <AgentComposer
            composer={composer}
            setComposer={setComposer}
            agentColor={activeAgentColor}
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
            activeProfile={
              btwActive && askAgent ? { ...activeProfile, agent: askAgent } : activeProfile
            }
            btwActive={btwActive}
            activeTab={activeTab}
            defaultModel={defaultModel}
            usedTokens={usedTokens}
            sessionCost={sessionCost}
            contextLimit={contextLimit}
            contextPercent={contextPercent}
            contextBreakdown={contextBreakdown}
            contextHealth={contextHealth}
            activeSessionId={activeSessionId}
            showStopButton={showStopButton}
            modeLabel={modeLabel}
            onSelectTab={handleSelectTab}
            composerInputRef={composerInputRef}
            composerRootRef={composerRootRef}
            suggestionPopupRef={suggestionPopupRef}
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
            onResizeDoubleClick={resetComposerHeight}
            onResizeKeyDown={handleComposerResizeKeyDown}
            insertComposerTrigger={insertComposerTrigger}
            onWorkflowCommand={insertWorkflowCommand}
            onAddTerminalOutput={() => void addTerminalOutputToComposer()}
            attachFromDialog={attachFromDialog}
            focusComposer={focusComposer}
            selectComposerSuggestion={selectComposerSuggestion}
            onSelectModel={handleSelectModel}
            onSelectVariant={handleSelectVariant}
            onAgentChange={(agentId) => {
              if (btwActive) {
                setAskAgent(agentId);
                return;
              }
              void updateActiveProfile({ agent: agentId });
            }}
            updateActiveProfile={updateActiveProfile}
            openOpenCodeCenter={openOpenCodeCenter}
            abortCurrentSession={stopCurrentSession}
            compactSession={compactSession}
            forkSession={forkSession}
          />

        </>
      )}

      {activeForm && (
        <FormModal key={activeForm.id} form={activeForm} onClose={() => setActiveForm(null)} />
      )}
    </div>
  );
}
