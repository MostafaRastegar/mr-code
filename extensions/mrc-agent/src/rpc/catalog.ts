import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_list_sessions: async (args, deps) => {
      return deps.manager.listSessions({
        directory: value(args, 'directory'),
        parentId: value(args, 'parentId'),
        archived: value(args, 'archived'),
        search: value(args, 'search'),
        limit: value(args, 'limit'),
        order: value(args, 'order'),
        cursor: value(args, 'cursor'),
      });
  },

  agent_list_agents: async (args, deps) => {
      return deps.manager.listAgents();
  },

  agent_list_commands: async (args, deps) => {
      return deps.manager.listCommands();
  },

  agent_list_models: async (args, deps) => {
      return deps.manager.listModels();
  },

  agent_list_providers: async (args, deps) => {
      return deps.manager.listProviders();
  },

  agent_list_skills: async (args, deps) => {
      return deps.manager.listSkills(value(args, 'directory'));
  },

  agent_create_skill: async (args, deps) => {
      return deps.manager.createSkill({
        scope: value(args, 'scope', 'global') as 'global' | 'workspace',
        id: String(args.id ?? ''),
        name: typeof args.name === 'string' ? args.name : undefined,
        description: typeof args.description === 'string' ? args.description : undefined,
        content: typeof args.content === 'string' ? args.content : undefined,
        directory: value(args, 'directory'),
      });
  },

  agent_list_projects: async (args, deps) => {
      return deps.manager.listProjects();
  },

  agent_list_mcp: async (args, deps) => {
      return deps.manager.listMcp(value(args, 'directory'));
  },

  agent_list_mcp_resources: async (args, deps) => {
      return deps.manager.listMcpResources(value(args, 'directory'));
  },

  agent_list_plugins: async (args, deps) => {
      return deps.manager.listPlugins();
  },

  agent_check_plugin_updates: async (args, deps) => {
      return deps.manager.checkPluginUpdates(value(args, 'target'));
  },

  agent_update_plugins: async (args, deps) => {
      return deps.manager.updatePlugins(Array.isArray(args.targets) ? args.targets : []);
  },

};
