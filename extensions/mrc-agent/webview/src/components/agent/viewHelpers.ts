import { agentStore, type AgentMessage } from '../../stores/agent';

export const RESOLVED_CHANGES_STORAGE_KEY = 'forge-agent-resolved-changes';
export const TAB_PROFILES_STORAGE_KEY = 'forge-agent-tab-profiles';
export const DRAFT_SESSION_KEY = '__draft__';

export function resolveWorkspaceFilePath(path: string, rootPath: string | null): string {
  if (!path) return path;
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return path;
  return rootPath ? `${rootPath.replace(/[\\/]+$/, '')}/${path.replace(/^[\\/]+/, '')}` : path;
}

export function messageText(message: AgentMessage): string {
  const content = message.content;
  let extracted = '';
  if (Array.isArray(content)) {
    const parts = content
      .filter(
        (part) =>
          Boolean(part) &&
          typeof part === 'object' &&
          (part as { type?: string; text?: string }).type === 'text'
      )
      .map((part) => (part as { text?: string }).text ?? '')
      .filter(Boolean);
    if (parts.length > 0) extracted = parts.join('\n\n');
  } else if (typeof content === 'string') {
    extracted = content;
  }
  if (!extracted && typeof message.text === 'string') extracted = message.text;
  return extracted;
}

export function latestUserPromptText(
  displayMessages: AgentMessage[],
  lastPrompt: { sessionId: string | null; text: string },
  activeSessionId: string | null
): string {
  if (lastPrompt.text && lastPrompt.sessionId === activeSessionId) return lastPrompt.text;
  for (let index = displayMessages.length - 1; index >= 0; index -= 1) {
    const message = displayMessages[index];
    if (message.type === 'user' || message.role === 'user') {
      const extracted = messageText(message);
      if (extracted.trim()) return extracted;
    }
  }
  return '';
}

export function promptMessageForRevert(
  target: AgentMessage,
  displayMessages: AgentMessage[]
): AgentMessage | null {
  if (target.type === 'user' || target.role === 'user') return target;
  const targetIndex = displayMessages.findIndex((message) => message.id === target.id);
  const startIndex = targetIndex >= 0 ? targetIndex : displayMessages.length - 1;
  for (let index = startIndex; index >= 0; index -= 1) {
    const message = displayMessages[index];
    if (message.type === 'user' || message.role === 'user') {
      if (messageText(message).trim()) return message;
    }
  }
  return null;
}

export async function fetchGitChangePaths(rootPath: string | null): Promise<string[]> {
  if (!rootPath) return [];
  try {
    const { invoke } = await import('../../lib/tauri');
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

export function isActiveSessionBusy(): boolean {
  const state = agentStore.getState();
  const session = state.sessions.find((item) => item.id === state.activeSessionId);
  if (!session) return false;
  return (session.time?.busy ?? 0) > (session.time?.idle ?? 0);
}
