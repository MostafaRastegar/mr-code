import { writable, get } from '../store';
import { emitLocalEvent } from './events';

export interface RemoteState {
  url: string | null;
  token: string;
  connected: boolean;
  connecting: boolean;
  error: string | null;
  serverInfo: Record<string, any> | null;
  remoteWorkspaceRoot: string | null;
}

const URL_KEY = 'mrcode-remote-url';
const TOKEN_KEY = 'mrcode-remote-token';

function loadUrl(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(URL_KEY);
  } catch {
    return null;
  }
}

function loadToken(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function normalizeUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '');
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    url = `http://${url}`;
  }
  return url;
}

const initialUrl = loadUrl();
const initialToken = loadToken();

export const remoteStore = writable<RemoteState>({
  url: initialUrl,
  token: initialToken,
  connected: false,
  connecting: false,
  error: null,
  serverInfo: null,
  remoteWorkspaceRoot: null,
});

export function setRemoteWorkspaceRoot(path: string | null): void {
  remoteStore.update((state) => {
    state.remoteWorkspaceRoot = path;
    return state;
  });
}

export function isRemoteWorkspaceActive(): boolean {
  const state = get(remoteStore);
  return Boolean(state.connected && state.url && state.remoteWorkspaceRoot);
}

let streamAbort: AbortController | null = null;
let streamGeneration = 0;
let userDisconnected = false;
let autoConnectStarted = false;

function persistConfig(url: string | null, token: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (url) {
      localStorage.setItem(URL_KEY, url);
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } else {
      localStorage.removeItem(URL_KEY);
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
  }
}

export function getRemoteConfig(): { url: string | null; token: string } {
  const state = get(remoteStore);
  return { url: state.url, token: state.token };
}

export async function remoteRpc<T = any>(
  command: string,
  args: Record<string, any> = {},
  timeoutMs = 120000
): Promise<T> {
  const { url, token } = getRemoteConfig();
  if (!url) {
    throw new Error('Remote server is not connected');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${url}/rpc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ command, args: args ?? {} }),
      signal: controller.signal,
    });
    const text = await response.text();
    let payload: any;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`Remote server returned invalid response (${response.status})`);
    }
    if (!response.ok) {
      throw new Error(payload?.error || `Remote server error (${response.status})`);
    }
    if (!payload?.ok) {
      throw new Error(payload?.error || `Remote command failed: ${command}`);
    }
    return payload.result as T;
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error(`Remote command timed out: ${command}`);
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timer);
  }
}

function parseSseBlock(block: string): void {
  const dataLines: string[] = [];
  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return;
  const data = dataLines.join('\n');
  if (!data) return;
  try {
    const message = JSON.parse(data);
    if (message && typeof message.event === 'string') {
      emitLocalEvent(message.event, message.payload);
    }
  } catch {
  }
}

async function runEventStream(url: string, token: string, generation: number): Promise<void> {
  let backoff = 1000;
  const controller = new AbortController();
  streamAbort = controller;
  const generationMatches = () => generation === streamGeneration && !userDisconnected;

  while (generationMatches()) {
    try {
      const response = await fetch(`${url}/events${token ? `?token=${encodeURIComponent(token)}` : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`Event stream failed (${response.status})`);
      }
      remoteStore.update((state) => {
        state.connected = true;
        state.connecting = false;
        state.error = null;
        return state;
      });
      backoff = 1000;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (generationMatches()) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let separator = buffer.indexOf('\n\n');
        while (separator >= 0) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          parseSseBlock(block);
          separator = buffer.indexOf('\n\n');
        }
      }
    } catch (error: any) {
      if (controller.signal.aborted || !generationMatches()) break;
      remoteStore.update((state) => {
        state.connected = false;
        state.error = error instanceof Error ? error.message : String(error);
        return state;
      });
    }
    if (!generationMatches()) break;
    await new Promise((resolve) => setTimeout(resolve, backoff));
    backoff = Math.min(backoff * 2, 5000);
  }
}

export async function connectRemote(inputUrl: string, inputToken = ''): Promise<RemoteState> {
  const url = normalizeUrl(inputUrl);
  if (!url) {
    throw new Error('Server URL is required');
  }
  const token = inputToken.trim();
  userDisconnected = false;
  streamGeneration += 1;
  streamAbort?.abort();
  streamAbort = null;
  persistConfig(url, token);
  remoteStore.update((state) => {
    state.url = url;
    state.token = token;
    state.connecting = true;
    state.connected = false;
    state.error = null;
    return state;
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${url}/health`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      throw new Error(payload?.error || `Server returned ${response.status}`);
    }
  } catch (error: any) {
    const message =
      error?.name === 'AbortError'
        ? 'Connection timed out'
        : error instanceof Error
          ? error.message
          : String(error);
    remoteStore.update((state) => {
      state.connecting = false;
      state.connected = false;
      state.error = `Failed to connect to ${url}: ${message}`;
      return state;
    });
    throw new Error(`Failed to connect to ${url}: ${message}`);
  } finally {
    clearTimeout(timer);
  }

  let serverInfo: Record<string, any> | null = null;
  try {
    serverInfo = await remoteRpc<Record<string, any>>('server_info');
  } catch {
    serverInfo = null;
  }
  remoteStore.update((state) => {
    state.connecting = false;
    state.connected = true;
    state.error = null;
    state.serverInfo = serverInfo;
    return state;
  });
  void runEventStream(url, token, streamGeneration);
  return get(remoteStore);
}

export function disconnectRemote(clearConfig = true): void {
  userDisconnected = true;
  streamGeneration += 1;
  streamAbort?.abort();
  streamAbort = null;
  if (clearConfig) persistConfig(null, '');
  remoteStore.update((state) => {
    state.connected = false;
    state.connecting = false;
    state.error = null;
    state.serverInfo = null;
    state.remoteWorkspaceRoot = null;
    if (clearConfig) {
      state.url = null;
      state.token = '';
    }
    return state;
  });
}

export async function ensureRemoteAutoConnect(): Promise<void> {
  if (autoConnectStarted || typeof window === 'undefined') return;
  autoConnectStarted = true;
  const { url, token } = getRemoteConfig();
  if (!url) return;
  try {
    await connectRemote(url, token);
  } catch {
  }
}

export function resetAutoConnectForTests(): void {
  autoConnectStarted = false;
}


const REMOTE_FILE_COMMANDS = new Set([
  'read_file',
  'read_file_data_url',
  'write_file',
  'read_directory',
  'create_file',
  'create_folder',
  'delete_file',
  'delete_folder',
  'rename_path',
  'copy_path',
  'move_path',
  'get_file_language',
  'search_files',
  'search_in_files',
  'replace_in_files',
  'workspace_find_files',
  'workspace_find_text',
  'list_directory',
  'read_directory_tree',
]);

function isRemoteOnlyCommand(command: string): boolean {
  return (
    command.startsWith('git_') ||
    command.startsWith('terminal_') ||
    command.startsWith('agent_') ||
    [
      'create_terminal',
      'write_to_terminal',
      'resize_terminal',
      'close_terminal',
      'list_terminals',
      'create_terminal_with_options',
      'register_terminal_profile',
      'unregister_terminal_profile',
      'get_terminal_profile',
      'list_terminal_profiles',
    ].includes(command)
  );
}

export function shouldRouteToRemote(command: string, _args?: any): boolean {
  const state = get(remoteStore);
  if (!state.connected || !state.url) return false;
  if (isRemoteOnlyCommand(command)) return true;
  if (!state.remoteWorkspaceRoot) return false;
  if (REMOTE_FILE_COMMANDS.has(command)) return true;
  return false;
}

export async function invokeRemote<T>(command: string, args?: any): Promise<T> {
  const a = args && typeof args === 'object' ? { ...args } : {};
  if (command === 'create_terminal' && typeof a.cwd === 'string' && !a.cwd.trim()) {
    a.cwd = null;
  }
  return remoteRpc<T>(command, a);
}
