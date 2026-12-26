import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_list_permissions: async (args, deps) => {
      return deps.manager.listPermissions(args.sessionId);
  },

  agent_respond_permission: async (args, deps) => {
      return deps.manager.respondPermission(
        args.sessionId,
        args.requestId,
        args.decision,
        value(args, 'message')
      );
  },

  agent_list_saved_permissions: async (args, deps) => {
      return deps.manager.listSavedPermissions();
  },

  agent_update_saved_permission: async (args, deps) => {
      return deps.manager.updateSavedPermission(args.permissionId, {
        action: value(args, 'action'),
        resource: value(args, 'resource'),
      });
  },

  agent_delete_saved_permission: async (args, deps) => {
      return deps.manager.deleteSavedPermission(args.permissionId);
  },

  agent_list_inbox: async (args, deps) => {
      return deps.manager.listInbox(args.sessionId);
  },

  agent_update_inbox: async (args, deps) => {
      return deps.manager.updateInbox(args.sessionId, args.inboxId, args.delivery);
  },

  agent_cancel_inbox: async (args, deps) => {
      return deps.manager.cancelInbox(args.sessionId, args.inboxId);
  },

  agent_list_forms: async (args, deps) => {
      return deps.manager.listForms();
  },

  agent_list_session_forms: async (args, deps) => {
      return deps.manager.listSessionForms(args.sessionId);
  },

  agent_get_session_form: async (args, deps) => {
      return deps.manager.getSessionForm(args.sessionId, args.formId);
  },

  agent_reply_form: async (args, deps) => {
      return deps.manager.replyForm(args.sessionId, args.formId, args.answer);
  },

  agent_cancel_form: async (args, deps) => {
      return deps.manager.cancelForm(args.sessionId, args.formId, value(args, 'message'));
  },

};
