import { invoke } from '../../tauri';
import type { AgentForm, AgentInboxItem, SavedPermission } from './types';

export const permissionsApi = {

  listPermissions(sessionId: string) {
    return invoke<{ data?: unknown[] }>('agent_list_permissions', { sessionId });
  },

  respondPermission(
    sessionId: string,
    requestId: string,
    decision: 'once' | 'always' | 'reject',
    message?: string,
  ) {
    return invoke('agent_respond_permission', {
      sessionId,
      requestId,
      decision,
      message: message ?? null,
    });
  },

  listSavedPermissions() {
    return invoke<{ data?: SavedPermission[] }>('agent_list_saved_permissions');
  },

  updateSavedPermission(permissionId: string, updates: { action?: string; resource?: string }) {
    return invoke('agent_update_saved_permission', {
      permissionId,
      action: updates.action ?? null,
      resource: updates.resource ?? null,
    });
  },

  deleteSavedPermission(permissionId: string) {
    return invoke('agent_delete_saved_permission', { permissionId });
  },

  listInbox(sessionId: string) {
    return invoke<{ data?: AgentInboxItem[] }>('agent_list_inbox', { sessionId });
  },

  updateInbox(sessionId: string, inboxId: string, delivery: unknown) {
    return invoke('agent_update_inbox', { sessionId, inboxId, delivery });
  },

  cancelInbox(sessionId: string, inboxId: string) {
    return invoke('agent_cancel_inbox', { sessionId, inboxId });
  },

  listForms() {
    return invoke<{ data?: AgentForm[] }>('agent_list_forms');
  },

  listSessionForms(sessionId: string) {
    return invoke<{ data?: AgentForm[] }>('agent_list_session_forms', { sessionId });
  },

  getSessionForm(sessionId: string, formId: string) {
    return invoke<{ data?: AgentForm }>('agent_get_session_form', { sessionId, formId });
  },

  replyForm(sessionId: string, formId: string, answer: Record<string, unknown>) {
    return invoke('agent_reply_form', { sessionId, formId, answer });
  },

  cancelForm(sessionId: string, formId: string, message?: string) {
    return invoke('agent_cancel_form', {
      sessionId,
      formId,
      message: message ?? null,
    });
  },

};
