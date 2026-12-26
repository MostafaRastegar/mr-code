import { invoke } from '../../tauri';

export const integrationsApi = {

  listIntegrations() {
    return invoke<{ data?: unknown[] }>('agent_list_integrations');
  },

  getIntegration(integrationId: string) {
    return invoke<{ data?: unknown }>('agent_get_integration', { integrationId });
  },

  connectIntegrationOAuth(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string,
  ) {
    return invoke<{ data?: Record<string, unknown> }>('agent_connect_integration_oauth', {
      integrationId,
      methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  },

  getIntegrationOAuthAttempt(integrationId: string, attemptId: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_get_integration_oauth_attempt', {
      integrationId,
      attemptId,
    });
  },

  completeIntegrationOAuth(integrationId: string, attemptId: string, code?: string) {
    return invoke('agent_complete_integration_oauth', {
      integrationId,
      attemptId,
      code: code ?? null,
    });
  },

  cancelIntegrationOAuth(integrationId: string, attemptId: string) {
    return invoke('agent_cancel_integration_oauth', { integrationId, attemptId });
  },

  connectIntegrationKey(integrationId: string, key: string, answer?: unknown, label?: string) {
    return invoke('agent_connect_integration_key', {
      integrationId,
      key,
      answer: answer ?? null,
      label: label ?? null,
    });
  },

  connectIntegrationCommand(integrationId: string, methodId: string, label?: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_connect_integration_command', {
      integrationId,
      methodId,
      label: label ?? null,
    });
  },

  getIntegrationCommandAttempt(integrationId: string, attemptId: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_get_integration_command_attempt', {
      integrationId,
      attemptId,
    });
  },

  cancelIntegrationCommand(integrationId: string, attemptId: string) {
    return invoke('agent_cancel_integration_command', { integrationId, attemptId });
  },

  connectIntegrationExternal(integrationId: string, methodId: string, answer?: unknown, label?: string) {
    return invoke('agent_connect_integration_external', {
      integrationId,
      methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  },

  listCredentials() {
    return invoke<{ data?: unknown[] }>('agent_list_credentials');
  },

  createCredential(input: Record<string, unknown>) {
    return invoke<{ data?: unknown }>('agent_create_credential', { input });
  },

  updateCredential(credentialId: string, label: string) {
    return invoke('agent_update_credential', { credentialId, label });
  },

  deleteCredential(credentialId: string) {
    return invoke('agent_delete_credential', { credentialId });
  },

  activateCredential(credentialId: string) {
    return invoke('agent_activate_credential', { credentialId });
  },

};
