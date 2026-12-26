import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_list_integrations: async (args, deps) => {
      return deps.manager.listIntegrations();
  },

  agent_get_integration: async (args, deps) => {
      return deps.manager.getIntegration(args.integrationId);
  },

  agent_connect_integration_oauth: async (args, deps) => {
      return deps.manager.connectIntegrationOAuth(
        args.integrationId,
        args.methodId,
        value(args, 'answer'),
        value(args, 'label')
      );
  },

  agent_get_integration_oauth_attempt: async (args, deps) => {
      return deps.manager.getIntegrationOAuthAttempt(args.integrationId, args.attemptId);
  },

  agent_complete_integration_oauth: async (args, deps) => {
      return deps.manager.completeIntegrationOAuth(
        args.integrationId,
        args.attemptId,
        value(args, 'code')
      );
  },

  agent_cancel_integration_oauth: async (args, deps) => {
      return deps.manager.cancelIntegrationOAuth(args.integrationId, args.attemptId);
  },

  agent_connect_integration_key: async (args, deps) => {
      return deps.manager.connectIntegrationKey(
        args.integrationId,
        args.key,
        value(args, 'answer'),
        value(args, 'label')
      );
  },

  agent_connect_integration_command: async (args, deps) => {
      return deps.manager.connectIntegrationCommand(
        args.integrationId,
        args.methodId,
        value(args, 'label')
      );
  },

  agent_get_integration_command_attempt: async (args, deps) => {
      return deps.manager.getIntegrationCommandAttempt(args.integrationId, args.attemptId);
  },

  agent_cancel_integration_command: async (args, deps) => {
      return deps.manager.cancelIntegrationCommand(args.integrationId, args.attemptId);
  },

  agent_connect_integration_external: async (args, deps) => {
      return deps.manager.connectIntegrationExternal(
        args.integrationId,
        args.methodId,
        value(args, 'answer'),
        value(args, 'label')
      );
  },

  agent_list_credentials: async (args, deps) => {
      return deps.manager.listCredentials();
  },

  agent_create_credential: async (args, deps) => {
      return deps.manager.createCredential(args.input);
  },

  agent_update_credential: async (args, deps) => {
      return deps.manager.updateCredential(args.credentialId, args.label);
  },

  agent_delete_credential: async (args, deps) => {
      return deps.manager.deleteCredential(args.credentialId);
  },

  agent_activate_credential: async (args, deps) => {
      return deps.manager.activateCredential(args.credentialId);
  },

};
