import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_get_config: async (args, deps) => {
      return deps.manager.getConfig();
  },

  agent_reload_config: async (args, deps) => {
      return deps.manager.reloadConfig();
  },

  agent_get_config_source: async (args, deps) => {
      return deps.manager.getConfigSource(
        value(args, 'scope', 'global') as 'global' | 'workspace',
        value(args, 'directory')
      );
  },

  agent_save_config_source: async (args, deps) => {
      return deps.manager.saveConfigSource(
        String(args.content ?? ''),
        value(args, 'scope', 'global') as 'global' | 'workspace',
        value(args, 'directory')
      );
  },

};
