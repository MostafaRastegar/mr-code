import { writable } from '../lib/store';
import type { StreamingProjection } from '../lib/agent/streaming';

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
  parentID?: string;
  outcome?: string;
  location?: { directory?: string };
  time?: { created?: number; updated?: number; busy?: number; idle?: number };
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

export interface AgentMessagePart {
  type?: string;
  id?: string;
  text?: string;
  name?: string;
  state?: {
    status?: string;
    input?: Record<string, unknown>;
    output?: unknown;
    error?: unknown;
  };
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
  [key: string]: unknown;
}

export interface AgentState {
  initialized: boolean;
  status: AgentStatus;
  detection: AgentDetection | null;
  sessions: AgentSession[];
  activeSessionId: string | null;
  messages: AgentMessage[];
  permissions: AgentPermission[];
  streaming: boolean;
  streamingProjection: StreamingProjection | null;
  loadingSessions: boolean;
  loadingMessages: boolean;
  starting: boolean;
  error: string | null;
  selectedAgent: 'build' | 'plan';
}

const initialState: AgentState = {
  initialized: false,
  status: { state: 'stopped' },
  detection: null,
  sessions: [],
  activeSessionId: null,
  messages: [],
  permissions: [],
  streaming: false,
  streamingProjection: null,
  loadingSessions: false,
  loadingMessages: false,
  starting: false,
  error: null,
  selectedAgent: 'build',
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
    state.permissions = [];
    state.streaming = false;
    state.streamingProjection = null;
    state.loadingSessions = false;
    state.loadingMessages = false;
    state.starting = false;
    state.error = null;
  });
}
