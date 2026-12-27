import { invoke } from '../../tauri';
import type { AgentModelRef, PromptExtra, SessionListOptions } from './types';

export const sessionsApi = {

  listSessions(options: SessionListOptions = {}) {
    return invoke<{ data?: unknown[]; cursor?: { next?: string | null } }>('agent_list_sessions', {
      directory: options.directory ?? null,
      parentId: options.parentId ?? null,
      archived: options.archived ?? null,
      search: options.search ?? null,
      limit: options.limit ?? null,
      order: options.order ?? null,
      cursor: options.cursor ?? null,
    });
  },

  createSession(options: {
    title?: string;
    agent?: string;
    model?: AgentModelRef;
    parentId?: string;
  }) {
    return invoke<{ data?: unknown }>('agent_create_session', {
      title: options.title ?? null,
      agent: options.agent ?? null,
      model: options.model ?? null,
      parentId: options.parentId ?? null,
    });
  },

  getSession(sessionId: string) {
    return invoke<{ data?: unknown }>('agent_get_session', { sessionId });
  },

  updateSession(sessionId: string, updates: { title?: string; archived?: boolean }) {
    return invoke('agent_update_session', {
      sessionId,
      title: updates.title ?? null,
      archived: updates.archived ?? null,
    });
  },

  deleteSession(sessionId: string) {
    return invoke('agent_delete_session', { sessionId });
  },

  forkSession(sessionId: string, before?: string) {
    return invoke<{ data?: unknown }>('agent_fork_session', {
      sessionId,
      before: before ?? null,
    });
  },

  compactSession(sessionId: string) {
    return invoke('agent_compact_session', { sessionId });
  },

  getContextUsage(sessionId: string) {
    return invoke<{ data?: unknown }>('agent_get_context_usage', { sessionId });
  },

  generateFromSession(sessionId: string, prompt: string, extra?: PromptExtra) {
    return invoke<{ data?: { text?: string; tokens?: unknown; cost?: unknown } }>(
      'agent_generate_from_session',
      {
        sessionId,
        prompt,
        extra: extra ?? null,
      }
    );
  },

  revertStage(sessionId: string, messageId: string, files?: boolean) {
    return invoke('agent_revert_stage', {
      sessionId,
      messageId,
      files: files ?? null,
    });
  },

  revertCommit(sessionId: string) {
    return invoke('agent_revert_commit', { sessionId });
  },

  revertClear(sessionId: string) {
    return invoke('agent_revert_clear', { sessionId });
  },

  getMessages(sessionId: string) {
    return invoke<{ data?: unknown[] }>('agent_get_messages', { sessionId });
  },

  sendPrompt(sessionId: string, text: string, extra?: PromptExtra) {
    return invoke('agent_send_prompt', {
      sessionId,
      text,
      extra: extra ?? null,
    });
  },

  runCommand(sessionId: string, name: string, text: string, extra?: PromptExtra) {
    return invoke('agent_run_command', {
      sessionId,
      name,
      text,
      extra: extra ?? null,
    });
  },

  abortSession(sessionId: string) {
    return invoke('agent_abort_session', { sessionId });
  },

  listActiveSessions() {
    return invoke<{ data?: Record<string, { type?: string }> }>('agent_list_active_sessions');
  },

  setMode(sessionId: string, agent: string) {
    return invoke('agent_set_mode', { sessionId, agent });
  },

  setModel(sessionId: string, model: AgentModelRef) {
    return invoke('agent_set_model', { sessionId, model });
  },

  searchFiles(query: string, directory?: string, type?: string) {
    return invoke<{ data?: unknown }>('agent_search_files', {
      query,
      directory: directory ?? null,
      fileType: type ?? null,
    });
  },

};
