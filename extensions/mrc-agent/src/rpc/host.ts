import {
  value,
  type AgentModelProfile,
  type AgentProfileSettingsUpdate,
  type RpcRoute,
} from './types';

import { detectGitChanges } from '../git-commit';
import { normalizeTerminalOptions } from '../terminalContent';


export const routes: Record<string, RpcRoute> = {

  host_open_dialog: async (args, deps) => {
      return deps.openFileDialog(Boolean(args.multiple), args.title);
  },

  host_open_settings: async (args, deps) => {
      await deps.openSettings();
      return null;
  },

  host_reload_window: async (args, deps) => {
      await deps.reloadWindow();
      return null;
  },

  host_open_center: async (args, deps) => {
      await deps.openCenter(args.tab ?? 'overview');
      return null;
  },

  host_close_center: async (args, deps) => {
      await deps.closeCenter();
      return null;
  },

  host_open_agent_fullscreen: async (_args, deps) => {
      await deps.openAgentFullscreen();
      return null;
  },

  host_close_agent_fullscreen: async (_args, deps) => {
      await deps.closeAgentFullscreen();
      return null;
  },

  host_confirm: async (args, deps) => {
      return deps.confirm(args.message, args.options ?? {});
  },

  host_input: async (args, deps) => {
      return deps.input(args.prompt, args.options ?? {});
  },

  host_notify: async (args, deps) => {
      await deps.notify(args.type ?? 'info', args.message ?? '');
      return null;
  },

  host_update_auto_approve: async (args, deps) => {
      const updates: Record<string, boolean> = {};
      if (args.key !== undefined) {
        if (typeof args.key === 'string' && typeof args.value === 'boolean') {
          updates[args.key] = args.value;
        }
      } else if (args.updates && typeof args.updates === 'object' && !Array.isArray(args.updates)) {
        for (const [key, value] of Object.entries(args.updates)) {
          if (typeof value === 'boolean') updates[key] = value;
        }
      }
      const scope =
        args.scope === 'workspace' || args.scope === 'global' ? args.scope : undefined;
      return deps.updateAutoApprove(updates, scope);
  },

  host_update_agent_profiles: async (args, deps) => {
      const updates: AgentProfileSettingsUpdate = {};
      if (typeof args.enabled === 'boolean') updates.enabled = args.enabled;
      if (args.profiles && typeof args.profiles === 'object' && !Array.isArray(args.profiles)) {
        const profiles: Record<string, AgentModelProfile | null> = {};
        for (const [agentId, raw] of Object.entries(args.profiles)) {
          if (!agentId) continue;
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            profiles[agentId] = null;
            continue;
          }
          const record = raw as Record<string, unknown>;
          const providerID = typeof record.providerID === 'string' ? record.providerID : '';
          const id = typeof record.id === 'string' ? record.id : '';
          const variant = typeof record.variant === 'string' ? record.variant : undefined;
          profiles[agentId] = providerID && id ? { providerID, id, ...(variant ? { variant } : {}) } : null;
        }
        updates.profiles = profiles;
      }
      return deps.updateAgentProfiles(updates);
  },

  host_read_file: async (args, deps) => {
      return deps.readFile(args.path);
  },

  host_open_text_document: async (args, deps) => {
      await deps.openTextDocument(args.path);
      return null;
  },

  host_read_terminal: async (args, deps) => {
      return deps.readTerminalContent(normalizeTerminalOptions(args));
  },

  host_run_in_terminal: async (args, deps) => {
      await deps.runInTerminal(
        String(args.command ?? ''),
        typeof args.title === 'string' ? args.title : undefined
      );
      return null;
  },

  host_set_binary_path: async (args, deps) => {
      await deps.setBinaryPath(String(args.path ?? ''));
      return null;
  },

  host_open_external: async (args, deps) => {
      await deps.openExternal(String(args.url ?? ''));
      return null;
  },

  host_get_config: async (args, deps) => {
      return deps.getHostConfig();
  },

  host_git_changes: async (_args, deps) => {
      const workspaceRoot = deps.getWorkspaceRoot();
      if (!workspaceRoot) {
        return { repoPath: '', branch: '', changes: [] };
      }
      return detectGitChanges(workspaceRoot);
  },

};
