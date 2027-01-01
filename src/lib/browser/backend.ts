import {
  BROWSER_PREFIX,
  OPFS_ROOT_PATH,
  browserCopyPath,
  browserCreateFile,
  browserCreateFolder,
  browserDeletePath,
  browserMovePath,
  browserReadDirectory,
  browserReadFile,
  browserReadFileDataUrl,
  browserRenamePath,
  browserReplaceInFiles,
  browserSaveFileDialog,
  browserSearchFiles,
  browserSearchInFiles,
  browserWriteFile,
  browserPickDirectory,
  browserPickFile,
} from './fs';
import { emitLocalEvent } from './events';
import { languageFromPath } from '../languages';
import { ensureRemoteAutoConnect, getRemoteConfig, remoteRpc } from './remote';
import {
  BUILTIN_COMMANDS,
  BUILTIN_MENU_ITEMS,
  builtinKeybindings,
  createBuiltinActivityItems,
} from './builtins';
import {
  applyUserKeybindings,
  type KeybindingInfo,
  type UserKeybindingEntry,
} from '../keybinding-editor';
import { normalizeKeybindingKey } from '../keybinding-utils';

interface PersistedSession {
  workspaceFolders: string[];
  recentProjects: string[];
}

const SESSION_KEY = 'mrcode-browser-session-v1';
function loadPersistedSession(): PersistedSession {
  if (typeof localStorage === 'undefined') {
    return { workspaceFolders: [], recentProjects: [] };
  }
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return { workspaceFolders: [], recentProjects: [] };
    const parsed = JSON.parse(raw);
    return {
      workspaceFolders: Array.isArray(parsed.workspaceFolders)
        ? parsed.workspaceFolders.filter((item: unknown) => typeof item === 'string')
        : [],
      recentProjects: Array.isArray(parsed.recentProjects)
        ? parsed.recentProjects.filter((item: unknown) => typeof item === 'string')
        : [],
    };
  } catch {
    return { workspaceFolders: [], recentProjects: [] };
  }
}

const persisted: PersistedSession = loadPersistedSession();

function savePersistedSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(persisted));
  } catch {
  }
}

const USER_KEYBINDINGS_KEY = 'mrcode-browser-keybindings-v1';

function loadUserKeybindings(): UserKeybindingEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(USER_KEYBINDINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          typeof entry.key === 'string' &&
          typeof entry.command === 'string'
      )
      .map((entry) => ({
        key: entry.key,
        command: entry.command,
        ...(typeof entry.when === 'string' && entry.when.trim()
          ? { when: entry.when.trim() }
          : {}),
      }));
  } catch {
    return [];
  }
}

let userKeybindings: UserKeybindingEntry[] = loadUserKeybindings();

function saveUserKeybindings(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(USER_KEYBINDINGS_KEY, JSON.stringify(userKeybindings));
  } catch {
  }
}

function effectiveKeybindings(): KeybindingInfo[] {
  const platform = currentPlatform();
  return applyUserKeybindings(
    builtinKeybindings(platform) as unknown as KeybindingInfo[],
    userKeybindings,
    platform
  );
}

function emitKeybindingsChanged(): void {
  emitLocalEvent('keybindings-cleared', '__user__');
}

function currentPlatform(): string {
  if (typeof navigator === 'undefined') return 'linux';
  const platform = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
  if (platform.includes('mac')) return 'macos';
  if (platform.includes('win')) return 'windows';
  return 'linux';
}

function getSessionState() {
  return {
    workspace_folders: [...persisted.workspaceFolders],
    recent_projects: [...persisted.recentProjects],
    active_extensions: [],
    installed_extensions: [],
    available_commands: BUILTIN_COMMANDS.map((command) => command.id),
    status_bar_items: [],
    context_keys: {},
    lifecycle: 'Ready',
  };
}

function workspaceFolderEntries() {
  return persisted.workspaceFolders.map((uri, index) => ({
    uri,
    name: uri.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || uri,
    index,
  }));
}

function emitSessionChanged(): void {
  savePersistedSession();
  const state = getSessionState();
  queueMicrotask(() => {
    emitLocalEvent('session-event', {
      type: 'StateChanged',
      data: { state },
    });
    emitLocalEvent('workspace-folders-changed', workspaceFolderEntries());
  });
}

function isLocalPath(value: unknown): value is string {
  return typeof value === 'string' && (value === BROWSER_PREFIX.slice(0, -1) || value.startsWith(BROWSER_PREFIX));
}

function requireLocalPath(path: unknown, command: string): string {
  if (!isLocalPath(path)) {
    throw new Error(`${command} requires a browser workspace path`);
  }
  return path;
}

function isRemoteConfigured(): boolean {
  return !!getRemoteConfig().url;
}

function remoteAgentFallback(command: string): unknown {
  if (command === 'agent_get_status') {
    return {
      state: 'error',
      binary: null,
      version: null,
      workspace: null,
      port: null,
      error: 'Remote server is not connected. Open the remote dialog and connect to an MRCode server.',
    };
  }
  if (command === 'agent_detect') {
    return {
      available: false,
      binary: null,
      version: null,
      error: 'Remote server is not connected.',
    };
  }
  if (command === 'agent_stop_server') {
    return {
      state: 'stopped',
      binary: null,
      version: null,
      workspace: null,
      port: null,
      error: null,
    };
  }
  throw new Error('Remote server is not connected');
}

function normalizeRemoteAgentArgs(command: string, args: any): any {
  if (!args || typeof args !== 'object') return args ?? {};
  const next = { ...args };
  if (command === 'agent_start_server' && isLocalPath(next.workspace)) {
    next.workspace = null;
  }
  if (command === 'agent_search_files' && isLocalPath(next.directory)) {
    next.directory = null;
  }
  return next;
}

async function handleLocalFileCommand(command: string, args: any): Promise<unknown> {
  switch (command) {
    case 'read_file':
      return browserReadFile(requireLocalPath(args?.path, command));
    case 'read_file_data_url':
      return browserReadFileDataUrl(requireLocalPath(args?.path, command));
    case 'write_file': {
      const path = requireLocalPath(args?.path, command);
      await browserWriteFile(path, args?.content ?? '');
      emitLocalEvent('file-changed', { path, event_type: 'modified' });
      return null;
    }
    case 'read_directory':
      return browserReadDirectory(requireLocalPath(args?.path, command));
    case 'create_file': {
      const path = requireLocalPath(args?.path, command);
      await browserCreateFile(path);
      emitLocalEvent('file-changed', { path, event_type: 'created' });
      return null;
    }
    case 'create_folder': {
      const path = requireLocalPath(args?.path, command);
      await browserCreateFolder(path);
      return null;
    }
    case 'delete_file': {
      const path = requireLocalPath(args?.path, command);
      await browserDeletePath(path, false);
      emitLocalEvent('file-changed', { path, event_type: 'deleted' });
      return null;
    }
    case 'delete_folder': {
      const path = requireLocalPath(args?.path, command);
      await browserDeletePath(path, true);
      emitLocalEvent('file-changed', { path, event_type: 'deleted' });
      return null;
    }
    case 'rename_path': {
      const oldPath = requireLocalPath(args?.oldPath, command);
      const newPath = requireLocalPath(args?.newPath, command);
      await browserRenamePath(oldPath, newPath);
      emitLocalEvent('file-changed', { path: newPath, event_type: 'renamed' });
      return null;
    }
    case 'copy_path': {
      const source = requireLocalPath(args?.source, command);
      const destinationDirectory = requireLocalPath(args?.destinationDirectory, command);
      return browserCopyPath(source, destinationDirectory);
    }
    case 'move_path': {
      const source = requireLocalPath(args?.source, command);
      const destinationDirectory = requireLocalPath(args?.destinationDirectory, command);
      const destination = await browserMovePath(
        source,
        destinationDirectory,
        Boolean(args?.overwrite)
      );
      emitLocalEvent('file-changed', { path: source, event_type: 'deleted' });
      emitLocalEvent('file-changed', { path: destination, event_type: 'renamed' });
      return destination;
    }
    case 'get_file_language':
      return languageFromPath(requireLocalPath(args?.path, command));
    case 'search_files': {
      const rootPath = requireLocalPath(args?.rootPath, command);
      return browserSearchFiles(args?.query ?? '', rootPath, args?.maxResults ?? 100);
    }
    case 'search_in_files': {
      const rootPath = requireLocalPath(args?.rootPath, command);
      return browserSearchInFiles(rootPath, args?.options ?? {});
    }
    case 'replace_in_files': {
      const rootPath = requireLocalPath(args?.rootPath, command);
      return browserReplaceInFiles(
        rootPath,
        args?.searchQuery ?? '',
        args?.replaceText ?? '',
        args?.options ?? {}
      );
    }
    case 'workspace_find_files': {
      const folders = Array.isArray(args?.folders) ? args.folders : [];
      const localFolders = folders.filter((folder: any) => isLocalPath(folder?.uri));
      if (localFolders.length === 0) return [];
      const maxResults = args?.options?.max_results ?? 2000;
      const results: string[] = [];
      for (const folder of localFolders) {
        const files = await browserSearchFiles('', folder.uri, maxResults);
        for (const file of files) {
          results.push(file.path);
          if (results.length >= maxResults) break;
        }
      }
      return results;
    }
    case 'workspace_find_text': {
      const folders = Array.isArray(args?.folders) ? args.folders : [];
      const localFolders = folders.filter((folder: any) => isLocalPath(folder?.uri));
      const options = args?.options ?? {};
      const results: any[] = [];
      for (const folder of localFolders) {
        const hits = await browserSearchInFiles(folder.uri, {
          query: options.pattern ?? '',
          caseSensitive: !!options.is_case_sensitive,
          useRegex: !!options.is_regex,
          wholeWord: !!options.is_word_match,
          includePattern: options.include ?? null,
          excludePattern: options.exclude ?? null,
          maxResults: options.max_results ?? 2000,
        });
        const byPath = new Map<string, any[]>();
        for (const hit of hits) {
          const matches = byPath.get(hit.path) ?? [];
          matches.push({
            line: hit.line,
            character: hit.column,
            length: hit.match.length,
            line_text: hit.text,
          });
          byPath.set(hit.path, matches);
        }
        for (const [relative, matches] of byPath.entries()) {
          results.push({ uri: `${folder.uri}/${relative}`, matches });
        }
      }
      return results;
    }
    default:
      throw new Error(`Unhandled local file command: ${command}`);
  }
}

function localPathForCommand(command: string, args: any): string | null {
  if (!args || typeof args !== 'object') return null;
  const candidates = [
    args.path,
    args.rootPath,
    args.oldPath,
    args.source,
    args.destinationDirectory,
    args.uri,
  ];
  for (const candidate of candidates) {
    if (isLocalPath(candidate)) return candidate;
  }
  if (command === 'workspace_find_files' || command === 'workspace_find_text') {
    const folders = Array.isArray(args.folders) ? args.folders : [];
    if (folders.some((folder: any) => isLocalPath(folder?.uri))) {
      return folders.find((folder: any) => isLocalPath(folder?.uri)).uri;
    }
  }
  return null;
}

const LOCAL_FILE_COMMANDS = new Set([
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
]);

export async function browserInvoke<T>(command: string, args?: any): Promise<T> {
  void ensureRemoteAutoConnect();
  const a = args && typeof args === 'object' ? args : {};

  if (LOCAL_FILE_COMMANDS.has(command)) {
    const localPath = localPathForCommand(command, a);
    if (localPath !== null) {
      return (await handleLocalFileCommand(command, a)) as T;
    }
    if (isRemoteConfigured()) {
      const result = await remoteRpc<T>(command, a);
      if (
        [
          'write_file',
          'create_file',
          'create_folder',
          'delete_file',
          'delete_folder',
          'rename_path',
          'copy_path',
          'move_path',
        ].includes(command)
      ) {
        emitLocalEvent('file-changed', {
          path: a.path ?? a.newPath ?? a.source ?? '',
          event_type: 'modified',
        });
      }
      return result;
    }
    throw new Error(
      'Remote server is not connected. Open the remote dialog and connect to an MRCode server.'
    );
  }

  if (
    command.startsWith('git_') ||
    command.startsWith('terminal_') ||
    ['create_terminal', 'write_to_terminal', 'resize_terminal', 'close_terminal', 'list_terminals', 'create_terminal_with_options', 'register_terminal_profile', 'unregister_terminal_profile', 'get_terminal_profile', 'list_terminal_profiles'].includes(command)
  ) {
    if (command.startsWith('git_')) {
      const repoPath = a.repoPath;
      if (isLocalPath(repoPath)) {
        throw new Error(
          'Source control requires a remote workspace. Connect to a server and open a remote folder.'
        );
      }
    }
    if (!isRemoteConfigured()) {
      throw new Error(
        'Remote server is not connected. Open the remote dialog and connect to an MRCode server.'
      );
    }
    const nextArgs = { ...a };
    if (command === 'create_terminal' && isLocalPath(nextArgs.cwd)) {
      nextArgs.cwd = null;
    }
    return remoteRpc<T>(command, nextArgs);
  }

  if (command.startsWith('agent_')) {
    if (!isRemoteConfigured()) {
      return remoteAgentFallback(command) as T;
    }
    return remoteRpc<T>(command, normalizeRemoteAgentArgs(command, a));
  }

  switch (command) {
    case 'get_session_lifecycle':
      return 'Ready' as T;
    case 'initialize_session':
      return null as T;
    case 'get_session_state':
      return getSessionState() as T;
    case 'add_workspace_folder': {
      const path = typeof a.path === 'string' ? a.path : '';
      if (!path) return null as T;
      if (!persisted.workspaceFolders.includes(path)) {
        persisted.workspaceFolders = [path, ...persisted.workspaceFolders];
      }
      persisted.recentProjects = [path, ...persisted.recentProjects.filter((item) => item !== path)];
      emitSessionChanged();
      return null as T;
    }
    case 'remove_workspace_folder': {
      const path = typeof a.path === 'string' ? a.path : '';
      persisted.workspaceFolders = persisted.workspaceFolders.filter((item) => item !== path);
      emitSessionChanged();
      return null as T;
    }
    case 'remove_recent_project': {
      const path = typeof a.path === 'string' ? a.path : '';
      persisted.recentProjects = persisted.recentProjects.filter((item) => item !== path);
      emitSessionChanged();
      return null as T;
    }
    case 'workspace_add_folder': {
      const uri = a.folder?.uri;
      if (typeof uri === 'string' && uri) {
        if (!persisted.workspaceFolders.includes(uri)) {
          persisted.workspaceFolders = [uri, ...persisted.workspaceFolders];
        }
        persisted.recentProjects = [uri, ...persisted.recentProjects.filter((item) => item !== uri)];
        emitSessionChanged();
      }
      return null as T;
    }
    case 'workspace_remove_folder': {
      const uri = typeof a.uri === 'string' ? a.uri : '';
      persisted.workspaceFolders = persisted.workspaceFolders.filter((item) => item !== uri);
      emitSessionChanged();
      return null as T;
    }
    case 'get_workspace_folders':
      return workspaceFolderEntries() as T;
    case 'get_workspace_configuration':
      return null as T;
    case 'update_workspace_configuration':
    case 'clear_workspace_data':
      return null as T;
    case 'get_file_decorations':
    case 'get_extension_contributions':
    case 'get_extension_snippets':
    case 'list_extensions':
    case 'get_status_bar_items':
    case 'extension_tree_get_children':
      return [] as T;
    case 'update_file_decorations':
    case 'register_file_decoration_provider':
      return (a.providerId ?? a.provider?.id ?? 'browser-provider') as T;
    case 'get_activity_bar_items':
      return createBuiltinActivityItems() as T;
    case 'get_all_commands':
      return BUILTIN_COMMANDS as T;
    case 'get_all_keybindings':
      return effectiveKeybindings() as T;
    case 'get_keybindings_for_command':
      return effectiveKeybindings().filter((binding) => binding.command === a.command) as T;
    case 'get_keybindings_for_key': {
      const platform = currentPlatform();
      const normalized = normalizeKeybindingKey(String(a.key ?? ''), platform);
      return effectiveKeybindings().filter(
        (binding) => normalizeKeybindingKey(binding.key, platform) === normalized
      ) as T;
    }
    case 'get_user_keybindings':
      return userKeybindings.map((entry) => ({ ...entry })) as T;
    case 'set_user_keybindings': {
      const input = Array.isArray(a.keybindings) ? a.keybindings : [];
      userKeybindings = input
        .filter(
          (entry: unknown): entry is UserKeybindingEntry =>
            !!entry &&
            typeof entry === 'object' &&
            typeof (entry as UserKeybindingEntry).key === 'string' &&
            typeof (entry as UserKeybindingEntry).command === 'string'
        )
        .map((entry: UserKeybindingEntry) => {
          const key = entry.key.trim();
          const command = entry.command.trim();
          if (!key || !command || command === '-') {
            throw new Error('Keybinding key and command cannot be empty');
          }
          const when = typeof entry.when === 'string' ? entry.when.trim() : '';
          return when ? { key, command, when } : { key, command };
        });
      saveUserKeybindings();
      emitKeybindingsChanged();
      return null as T;
    }
    case 'reset_keybindings':
      userKeybindings = [];
      saveUserKeybindings();
      emitKeybindingsChanged();
      return null as T;
    case 'get_menu_items':
      return BUILTIN_MENU_ITEMS.filter((item) => item.location === a.location) as T;
    case 'get_menu_items_filtered':
      return BUILTIN_MENU_ITEMS.filter((item) => item.location === a.location) as T;
    case 'reveal_in_file_manager':
      throw new Error('Revealing files in the OS file manager is only available in the desktop app.');
    case 'get_platform':
      return currentPlatform() as T;
    case 'get_resource_metrics':
      return {
        timestamp: Date.now(),
        main_process: { cpu_percent: 0, memory_mb: 0, pid: 0 },
        extension_host: null,
        system: {
          total_cpu_percent: 0,
          total_memory_mb: 0,
          used_memory_mb: 0,
          cpu_count: 1,
        },
      } as T;
    case 'write_clipboard_text': {
      const text = typeof a.text === 'string' ? a.text : '';
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return null as T;
      }
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      return null as T;
    }
    case 'read_clipboard_text': {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        return (await navigator.clipboard.readText()) as T;
      }
      return '' as T;
    }
    case 'create_new_window':
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('blank', '1');
        window.open(url.toString(), '_blank');
      }
      return null as T;
    case 'update_text_document':
      return 0 as T;
    case 'apply_text_edits':
      return [] as T;
    case 'list_repo_marketplace':
      return {
        repo: '',
        branch: '',
        source_url: 'https://github.com/MostafaRastegar/mr-code/tree/main/extensions',
        extensions: [],
        from_cache: false,
        fetched_at: 0,
        warning: 'MRCode Marketplace is available in the desktop app.',
      } as T;
    case 'get_installed_extensions':
    case 'get_active_extensions':
    case 'session_load_extension':
    case 'session_unload_extension':
    case 'session_delete_extension':
    case 'install_repo_marketplace':
    case 'install_extension':
    case 'uninstall_extension':
    case 'extension_execute_command':
    case 'trigger_extension_activation':
    case 'list_vscode_extensions':
    case 'import_vscode_extensions':
    case 'import_vscode_settings':
    case 'sync_vscode_settings':
    case 'get_session_configuration':
    case 'set_core_configuration_defaults':
    case 'extension_tree_notify_event':
    case 'extension_tree_get_item':
    case 'window_message_action':
    case 'window_input_box_submit':
    case 'window_quick_pick_select':
    case 'window_execute_command_result':
    case 'watch_file':
    case 'unwatch_file':
    case 'start_watching_file':
    case 'stop_watching_file':
    case 'editor_selection_changed':
    case 'editor_visible_ranges_changed':
    case 'editor_diagnostics_changed':
    case 'editor_document_opened':
    case 'editor_document_changed':
    case 'editor_document_saved':
    case 'editor_document_closed':
    case 'editor_active_editor_changed':
    case 'mark_document_saved':
    case 'minimize_to_tray':
    case 'restore_from_tray':
    case 'is_window_visible':
    case 'publish_diagnostics':
    case 'clear_diagnostics':
    case 'dispose_file_watcher':
      return null as T;
    case 'fs_read_file':
    case 'fs_write_file':
    case 'fs_stat':
    case 'fs_read_directory':
    case 'fs_create_directory':
    case 'fs_delete':
    case 'fs_rename':
    case 'fs_copy':
    case 'register_file_system_provider':
    case 'unregister_file_system_provider':
      return null as T;
    default:
      return null as T;
  }
}

export async function browserOpen(options?: any): Promise<any> {
  if (options?.directory) {
    return browserPickDirectory();
  }
  return browserPickFile();
}

export async function browserSaveDialog(options?: any): Promise<string | null> {
  return browserSaveFileDialog(options);
}

export function getBrowserOpfsPath(): string {
  return OPFS_ROOT_PATH;
}
