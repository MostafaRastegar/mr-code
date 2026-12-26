import { invoke } from '../../tauri';

export const shellsApi = {

  runSessionShell(sessionId: string, command: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_run_session_shell', {
      sessionId,
      command,
    });
  },

  listShells() {
    return invoke<{ data?: unknown[] }>('agent_list_shells');
  },

  runShell(command: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_run_shell', { command });
  },

  getShell(shellId: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_get_shell', { shellId });
  },

  deleteShell(shellId: string) {
    return invoke('agent_delete_shell', { shellId });
  },

  getShellOutput(shellId: string, cursor?: number, limit?: number) {
    return invoke<{ data?: { output?: string; cursor?: number; size?: number; truncated?: boolean } }>(
      'agent_get_shell_output',
      {
        shellId,
        cursor: cursor ?? null,
        limit: limit ?? null,
      },
    );
  },

};
