import { invoke } from '../../tauri';
import type { OpenCodeAgent, OpenCodeCommand, OpenCodeModel, OpenCodeProvider, OpenCodeSkill } from './types';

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

  listSkills() {
    return invoke<{ data?: OpenCodeSkill[] }>('agent_list_skills');
  },

  listProjects() {
    return invoke<unknown>('agent_list_projects');
  },

  listMcp() {
    return invoke<{ data?: unknown[] }>('agent_list_mcp');
  },

  listMcpResources() {
    return invoke<{ data?: unknown }>('agent_list_mcp_resources');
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

  getConfigSource() {
    return invoke<{ path?: string; content?: string }>('agent_get_config_source');
  },

  saveConfigSource(content: string) {
    return invoke<{ path?: string; content?: string }>('agent_save_config_source', { content });
  },

};
