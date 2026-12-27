import { value, type RpcRoute } from './types';


export const routes: Record<string, RpcRoute> = {

  agent_create_session: async (args, deps) => {
      const created = await deps.manager.createSession({
        title: value(args, 'title'),
        agent: value(args, 'agent'),
        model: value(args, 'model'),
        parentId: value(args, 'parentId'),
        location: value(args, 'location', deps.getWorkspaceRoot()),
      });
      const record =
        created && typeof created === 'object' && !Array.isArray(created)
          ? (created as Record<string, unknown>)
          : null;
      const nested =
        record?.data && typeof record.data === 'object' && !Array.isArray(record.data)
          ? (record.data as Record<string, unknown>)
          : null;
      const sessionId =
        typeof nested?.id === 'string'
          ? nested.id
          : typeof record?.id === 'string'
            ? record.id
            : '';
      if (sessionId) {
        try {
          await deps.syncSessionPermissions(sessionId);
        } catch {
          // Session remains usable; the next session event retries syncing.
        }
      }
      return created;
  },

  agent_get_session: async (args, deps) => {
      return deps.manager.getSession(args.sessionId);
  },

  agent_update_session: async (args, deps) => {
      return deps.manager.updateSession(args.sessionId, {
        title: value(args, 'title'),
        archived: value(args, 'archived'),
      });
  },

  agent_delete_session: async (args, deps) => {
      return deps.manager.deleteSession(args.sessionId);
  },

  agent_fork_session: async (args, deps) => {
      return deps.manager.forkSession(args.sessionId, value(args, 'before'));
  },

  agent_compact_session: async (args, deps) => {
      return deps.manager.compactSession(args.sessionId);
  },

  agent_get_context_usage: async (args, deps) => {
      return deps.manager.getContextUsage(args.sessionId);
  },

  agent_generate_from_session: async (args, deps) => {
      return deps.manager.generateFromSession(
        args.sessionId,
        String(args.prompt ?? ''),
        value(args, 'extra')
      );
  },

  agent_revert_stage: async (args, deps) => {
      return deps.manager.revertStage(args.sessionId, args.messageId, value(args, 'files'));
  },

  agent_revert_commit: async (args, deps) => {
      return deps.manager.revertCommit(args.sessionId);
  },

  agent_revert_clear: async (args, deps) => {
      return deps.manager.revertClear(args.sessionId);
  },

  agent_get_messages: async (args, deps) => {
      return deps.manager.getMessages(args.sessionId);
  },

  agent_send_prompt: async (args, deps) => {
      return deps.manager.sendPrompt(args.sessionId, args.text, value(args, 'extra'));
  },

  agent_run_command: async (args, deps) => {
      return deps.manager.runCommand(args.sessionId, args.name, args.text, value(args, 'extra'));
  },

  agent_abort_session: async (args, deps) => {
      return deps.manager.abortSession(args.sessionId);
  },

  agent_list_active_sessions: async (_args, deps) => {
      return deps.manager.listActiveSessions();
  },

  agent_set_mode: async (args, deps) => {
      return deps.manager.setSessionAgent(args.sessionId, args.agent);
  },

  agent_set_model: async (args, deps) => {
      return deps.manager.setSessionModel(args.sessionId, args.model);
  },

  agent_get_default_model: async (args, deps) => {
      return deps.manager.getDefaultModel();
  },

};
