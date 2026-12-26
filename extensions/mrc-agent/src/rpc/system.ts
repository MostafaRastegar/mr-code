import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_get_status: async (args, deps) => {
      return deps.manager.getStatus();
  },

  agent_detect: async (args, deps) => {
      return deps.manager.detect(value<string>(args, 'binaryPath'));
  },

  agent_start_server: async (args, deps) => {
      return deps.manager.startServer(
        value<string>(args, 'workspace', deps.getWorkspaceRoot()),
        value<string>(args, 'binaryPath', deps.getHostConfig().binaryPath || null)
      );
  },

  agent_stop_server: async (args, deps) => {
      return deps.manager.stopServer();
  },

  agent_search_files: async (args, deps) => {
      return deps.manager.findFiles(
        args.query,
        value(args, 'directory'),
        value(args, 'fileType')
      );
  },

};
