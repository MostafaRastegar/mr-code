import { value, type RpcRoute } from './types';

import { detectGitChanges } from '../git-commit';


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
      return deps.updateAutoApprove(updates);
  },

  host_read_file: async (args, deps) => {
      return deps.readFile(args.path);
  },

  host_open_text_document: async (args, deps) => {
      await deps.openTextDocument(args.path);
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
