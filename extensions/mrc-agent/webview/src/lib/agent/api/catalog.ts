import { invoke } from '../../tauri';
import type {
  ConfigScope,
  ConfigSourceResult,
  OpenCodeAgent,
  OpenCodeCommand,
  OpenCodeModel,
  OpenCodeProvider,
  OpenCodeSkill,
} from './types';

export const catalogApi = {

  listAgents() {
    return invoke<{ data?: OpenCodeAgent[] }>('agent_list_agents');
  },

  listCommands() {
    return invoke<{ data?: OpenCodeCommand[] }>('agent_list_commands');
  },

  listModels() {
    return invoke<{ data?: OpenCodeModel[] }>('agent_list_models');
  },

  getDefaultModel() {
    return invoke<{ data?: OpenCodeModel | null }>('agent_get_default_model');
  },

  listProviders() {
    return invoke<{ data?: OpenCodeProvider[] }>('agent_list_providers');
  },

  listSkills(directory?: string | null) {
    return invoke<{ data?: OpenCodeSkill[] }>('agent_list_skills', {
      directory: directory ?? null,
    });
  },

  createSkill(input: {
    scope: ConfigScope;
    id: string;
    name?: string;
    description?: string;
    content?: string;
    directory?: string | null;
  }) {
    return invoke<{ path: string; id: string; scope: ConfigScope }>('agent_create_skill', input);
  },

  listProjects() {
    return invoke<unknown>('agent_list_projects');
  },

  listMcp(directory?: string | null) {
    return invoke<{ data?: unknown[] }>('agent_list_mcp', {
      directory: directory ?? null,
    });
  },

  listMcpResources(directory?: string | null) {
    return invoke<{ data?: unknown }>('agent_list_mcp_resources', {
      directory: directory ?? null,
    });
  },

  listPlugins() {
    return invoke<{ data?: unknown[] }>('agent_list_plugins');
  },

  checkPluginUpdates(target?: string) {
    return invoke<{ data?: unknown[] }>('agent_check_plugin_updates', {
      target: target ?? null,
    });
  },

  updatePlugins(targets: string[]) {
    return invoke('agent_update_plugins', { targets });
  },

  getConfig() {
    return invoke<unknown>('agent_get_config');
  },

  reloadConfig() {
    return invoke('agent_reload_config');
  },

  getConfigSource(scope: ConfigScope = 'global', directory?: string | null) {
    return invoke<ConfigSourceResult>('agent_get_config_source', {
      scope,
      directory: directory ?? null,
    });
  },

  saveConfigSource(content: string, scope: ConfigScope = 'global', directory?: string | null) {
    return invoke<ConfigSourceResult>('agent_save_config_source', {
      content,
      scope,
      directory: directory ?? null,
    });
  },

};
