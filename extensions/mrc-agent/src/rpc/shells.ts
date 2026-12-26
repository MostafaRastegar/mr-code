import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_run_session_shell: async (args, deps) => {
      return deps.manager.runSessionShell(args.sessionId, args.command);
  },

  agent_list_shells: async (args, deps) => {
      return deps.manager.listShells();
  },

  agent_run_shell: async (args, deps) => {
      return deps.manager.runShell(args.command);
  },

  agent_get_shell: async (args, deps) => {
      return deps.manager.getShell(args.shellId);
  },

  agent_delete_shell: async (args, deps) => {
      return deps.manager.deleteShell(args.shellId);
  },

  agent_get_shell_output: async (args, deps) => {
      return deps.manager.getShellOutput(
        args.shellId,
        value(args, 'cursor'),
        value(args, 'limit')
      );
  },

};
