import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import {
  listen as tauriListen,
  type EventCallback,
  type UnlistenFn,
} from '@tauri-apps/api/event';
import { getCurrentWindow as tauriGetCurrentWindow, type Window } from '@tauri-apps/api/window';
import { open as tauriOpen, save as tauriSave } from '@tauri-apps/plugin-dialog';

export type { UnlistenFn };

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

let mockTerminalCounter = 0;

function getMockPlatform(): string {
  if (typeof navigator === 'undefined') return 'linux';
  const platform = (navigator.platform || '').toLowerCase();
  if (platform.includes('win')) return 'windows';
  if (platform.includes('mac')) return 'macos';
  return 'linux';
}

function createBuiltInActivityItems() {
  return [
    {
      id: 'explorer',
      owner: '__core__',
      title: 'Explorer',
      icon: 'folder',
      priority: 1000,
      visible: true,
    },
    {
      id: 'agent',
      owner: '__core__',
      title: 'Agent',
      icon: 'robot',
      priority: 950,
      visible: true,
    },
    {
      id: 'search',
      owner: '__core__',
      title: 'Search',
      icon: 'search',
      priority: 900,
      visible: true,
    },
    {
      id: 'scm',
      owner: '__core__',
      title: 'Source Control',
      icon: 'git-branch',
      priority: 800,
      visible: true,
    },
    {
      id: 'debug',
      owner: '__core__',
      title: 'Run and Debug',
      icon: 'bug',
      priority: 700,
      visible: true,
    },
    {
      id: 'extensions',
      owner: '__core__',
      title: 'Extensions',
      icon: 'puzzle',
      priority: 600,
      visible: true,
    },
  ];
}

function mockInvoke(command: string, args?: any): unknown {
  switch (command) {
    case 'get_session_lifecycle':
      return 'Ready';
    case 'get_session_state':
      return {
        workspace_folders: [],
        recent_projects: [],
        active_extensions: [],
        installed_extensions: [],
        available_commands: [],
        status_bar_items: [],
        context_keys: {},
        lifecycle: 'Ready',
      };
    case 'initialize_session':
    case 'window_message_action':
    case 'window_input_box_submit':
    case 'window_quick_pick_select':
    case 'window_execute_command_result':
    case 'terminal_ready':
    case 'write_to_terminal':
    case 'resize_terminal':
    case 'close_terminal':
    case 'watch_file':
    case 'unwatch_file':
    case 'start_watching_file':
    case 'stop_watching_file':
    case 'editor_selection_changed':
    case 'remove_recent_project':
    case 'editor_visible_ranges_changed':
    case 'update_text_document':
    case 'minimize_to_tray':
    case 'restore_from_tray':
    case 'publish_diagnostics':
    case 'clear_diagnostics':
      return undefined;
    case 'get_status_bar_items':
      return [];
    case 'get_activity_bar_items':
      return createBuiltInActivityItems();
    case 'get_extension_contributions':
    case 'read_directory':
    case 'search_files':
    case 'search_in_files':
    case 'get_all_commands':
    case 'get_all_keybindings':
    case 'get_keybindings_for_command':
    case 'get_menu_items':
    case 'get_menu_items_filtered':
    case 'get_workspace_folders':
    case 'list_extensions':
    case 'search_marketplace':
    case 'get_git_status':
    case 'git_log':
    case 'git_list_branches':
      return [];
    case 'create_terminal':
      mockTerminalCounter += 1;
      return `browser-terminal-${mockTerminalCounter}`;
    case 'agent_get_status':
      return {
        state: 'error',
        binary: null,
        version: null,
        workspace: null,
        port: null,
        error: 'OpenCode server is unavailable in browser preview.',
      };
    case 'agent_detect':
      return {
        available: false,
        binary: null,
        version: null,
        error: 'OpenCode binary detection requires the desktop app.',
      };
    case 'agent_start_server':
    case 'agent_stop_server':
      return {
        state: 'stopped',
        binary: null,
        version: null,
        workspace: null,
        port: null,
        error: null,
      };
    case 'agent_list_sessions':
      return { data: [], cursor: { next: null } };
    case 'agent_create_session':
      return {
        data: {
          id: 'browser-session',
          title: args?.title ?? 'Session',
          agent: args?.agent ?? 'build',
        },
      };
    case 'agent_set_mode':
      return {};
    case 'agent_get_messages':
    case 'agent_abort_session':
    case 'agent_list_permissions':
    case 'agent_list_saved_permissions':
    case 'agent_list_agents':
    case 'agent_list_commands':
    case 'agent_list_models':
    case 'agent_list_providers':
    case 'agent_list_skills':
    case 'agent_list_mcp':
    case 'agent_list_plugins':
    case 'agent_list_integrations':
    case 'agent_list_credentials':
    case 'agent_list_shells':
    case 'agent_list_forms':
    case 'agent_list_session_forms':
    case 'agent_list_inbox':
      return { data: [] };
    case 'agent_get_default_model':
    case 'agent_get_session':
    case 'agent_get_integration':
    case 'agent_list_mcp_resources':
    case 'agent_get_session_form':
      return { data: null };
    case 'agent_get_config':
      return [];
    case 'agent_send_prompt':
    case 'agent_respond_permission':
      return {};
    case 'get_platform':
      return getMockPlatform();
    case 'get_file_language':
      return args?.path?.endsWith('.rs')
        ? 'rust'
        : args?.path?.endsWith('.ts') || args?.path?.endsWith('.tsx')
          ? 'typescript'
          : args?.path?.endsWith('.json')
            ? 'json'
            : 'plaintext';
    case 'read_file':
      return '';
    case 'copy_path':
      return args?.source ?? '';
    case 'create_file':
    case 'create_folder':
    case 'delete_file':
    case 'delete_folder':
    case 'rename_path':
      return undefined;
    case 'git_status':
      return { branch: 'main', files: [], ahead: 0, behind: 0 };
    default:
      if (command.startsWith('agent_')) return {};
      return null;
  }
}

export async function invoke<T>(command: string, args?: any): Promise<T> {
  if (isTauriRuntime()) {
    return tauriInvoke<T>(command, args);
  }
  return mockInvoke(command, args) as T;
}

export async function listen<T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return tauriListen<T>(event, handler);
  }
  void event;
  void handler;
  return () => {};
}

const mockWindow = {
  setTitle: async () => {},
  onCloseRequested: async () => () => {},
} as unknown as Window;

export function getCurrentWindow(): Window {
  return isTauriRuntime() ? tauriGetCurrentWindow() : mockWindow;
}

export async function open(options?: any): Promise<any> {
  if (isTauriRuntime()) {
    return tauriOpen(options);
  }
  void options;
  return null;
}

export async function saveFileDialog(options?: any): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriSave(options);
  }
  void options;
  return null;
}
