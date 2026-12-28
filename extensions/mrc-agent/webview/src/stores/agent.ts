import { writable } from '../lib/store';
import type { StreamingProjection } from '../lib/agent/streaming';
import type {
  AgentContextUsage,
  AgentForm,
  AgentInboxItem,
  AgentModelRef,
  OpenCodeAgent,
  OpenCodeCommand,
  OpenCodeModel,
} from '../lib/agent/api';

export interface AgentStatus {
  state: 'stopped' | 'starting' | 'ready' | 'error' | string;
  binary?: string | null;
  version?: string | null;
  workspace?: string | null;
  port?: number | null;
  error?: string | null;
}

export interface AgentDetection {
  available: boolean;
  binary?: string | null;
  version?: string | null;
  error?: string | null;
}

export interface AgentSession {
  id: string;
  title?: string;
  agent?: string;
  model?: AgentModelRef;
  parentID?: string;
  outcome?: string;
  cost?: number;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
  location?: { directory?: string };
  time?: { created?: number; updated?: number; busy?: number; idle?: number; archived?: number };
  archived?: boolean;
  [key: string]: unknown;
}

export interface AgentShellInfo {
  id: string;
  status?: string;
  command: string;
  cwd?: string;
  pid?: number;
  exit?: number;
  signal?: string;
  sessionID?: string;
  time?: { started?: number; completed?: number };
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AgentPermission {
  id: string;
  sessionID?: string;
  sessionId?: string;
  session_id?: string;
  action: string;
  resources?: string[];
  message?: string | null;
  metadata?: Record<string, unknown> | null;
  save?: string[] | null;
}

export type PermissionDecision = 'once' | 'always' | 'reject';
export type PermissionResolutionDecision = PermissionDecision | 'resolved';

export interface AgentPermissionResolution {
  permission: AgentPermission;
  decision: PermissionResolutionDecision;
  at: number;
}

export interface AgentMessagePart {
  type?: string;
  id?: string;
  text?: string;
  name?: string;
  state?: {
    status?: string;
    input?: Record<string, unknown>;
    output?: unknown;
    content?: unknown;
    error?: unknown;
    metadata?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

export interface AgentMessageRetryError {
  type?: string;
  message?: string;
  status?: number;
  [key: string]: unknown;
}

export interface AgentMessageRetry {
  attempt?: number;
  at?: number;
  error?: AgentMessageRetryError | string;
  [key: string]: unknown;
}

export interface AgentMessage {
  id: string;
  type?: string;
  role?: string;
  agent?: string;
  model?: { id?: string; providerID?: string };
  content?: AgentMessagePart[];
  time?: { created?: number; completed?: number; firstToken?: number; streamed?: number };
  text?: string;
  command?: string;
  retry?: AgentMessageRetry | null;
  [key: string]: unknown;
}

export type AgentRecoveryReason = 'aborted' | 'failed' | 'interrupted' | 'error';

export interface AgentState {
  initialized: boolean;
  status: AgentStatus;
  detection: AgentDetection | null;
  sessions: AgentSession[];
  activeSessionId: string | null;
  messages: AgentMessage[];
  contextUsage: AgentContextUsage | null;
  permissions: AgentPermission[];
  permissionResolutions: AgentPermissionResolution[];
  forms: AgentForm[];
  inbox: AgentInboxItem[];
  activeSessions: Record<string, 'running'>;
  runningShells: AgentShellInfo[];
  childSessions: AgentSession[];
  viewingSessionId: string | null;
  viewingMessages: AgentMessage[];
  viewingLoading: boolean;
  agents: OpenCodeAgent[];
  commands: OpenCodeCommand[];
  models: OpenCodeModel[];
  defaultModel: OpenCodeModel | null;
  streaming: boolean;
  streamingProjection: StreamingProjection | null;
  loadingSessions: boolean;
  loadingMessages: boolean;
  starting: boolean;
  error: string | null;
  selectedAgent: string;
  sessionCursor: string | null;
  hasMoreSessions: boolean;
  resyncing: boolean;
  sessionRecovery: Record<string, AgentRecoveryReason>;
}

const initialState: AgentState = {
  initialized: false,
  status: { state: 'stopped' },
  detection: null,
  sessions: [],
  activeSessionId: null,
  messages: [],
  contextUsage: null,
  permissions: [],
  permissionResolutions: [],
  forms: [],
  inbox: [],
  activeSessions: {},
  runningShells: [],
  childSessions: [],
  viewingSessionId: null,
  viewingMessages: [],
  viewingLoading: false,
  agents: [],
  commands: [],
  models: [],
  defaultModel: null,
  streaming: false,
  streamingProjection: null,
  loadingSessions: false,
  loadingMessages: false,
  starting: false,
  error: null,
  selectedAgent: 'build',
  sessionCursor: null,
  hasMoreSessions: false,
  resyncing: false,
  sessionRecovery: {},
};

export const agentStore = writable<AgentState>(initialState);

export function updateAgentStore(updater: (state: AgentState) => void): void {
  agentStore.update((state) => {
    updater(state);
    return state;
  });
}

export function resetAgentStore(): void {
  updateAgentStore((state) => {
    state.initialized = true;
    state.status = { state: 'stopped' };
    state.sessions = [];
    state.activeSessionId = null;
    state.messages = [];
    state.contextUsage = null;
    state.permissions = [];
    state.permissionResolutions = [];
    state.forms = [];
    state.inbox = [];
    state.activeSessions = {};
    state.runningShells = [];
    state.childSessions = [];
    state.viewingSessionId = null;
    state.viewingMessages = [];
    state.viewingLoading = false;
    state.agents = [];
    state.commands = [];
    state.models = [];
    state.defaultModel = null;
    state.streaming = false;
    state.streamingProjection = null;
    state.loadingSessions = false;
    state.loadingMessages = false;
    state.starting = false;
    state.error = null;
    state.sessionCursor = null;
    state.hasMoreSessions = false;
    state.resyncing = false;
    state.sessionRecovery = {};
  });
}
