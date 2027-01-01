import test from 'node:test';
import assert from 'node:assert/strict';

function setupHost() {
  const handlers: Array<(event: { data: unknown }) => void> = [];
  const requests: Array<{ id: number; method: string; args: Record<string, unknown> }> = [];
  const deferred = new Map<string, Array<{ id: number; method: string; args: Record<string, unknown>; resolve: (result: unknown) => void }>>();
  const store = new Map<string, string>();
  let seq = 0;
  const respond = (id: number, result: unknown) => {
    for (const handler of handlers) handler({ data: { type: 'response', id, result } });
  };
  const sendEvent = (event: { type: string; data?: unknown }) => {
    for (const handler of handlers) {
      handler({ data: { type: 'event', event: 'agent://event', payload: event } });
    }
  };
  const setWindow = () => {
    (globalThis as any).window = {
      __MRC_AGENT_BOOTSTRAP__: {
        kind: 'agent',
        tab: 'overview',
        host: { workspaceRoot: '/workspace', binaryPath: '', readPermissionPolicy: 'ask' },
      },
      addEventListener(type: string, fn: (event: { data: unknown }) => void) {
        if (type === 'message') handlers.push(fn);
      },
      removeEventListener() {},
      dispatchEvent() { return true; },
    };
  };
  const setStorage = () => {
    (globalThis as any).localStorage = {
      getItem: (key: string) => (store.has(key) ? store.get(key) : null),
      setItem: (key: string, value: string) => store.set(key, String(value)),
      removeItem: (key: string) => store.delete(key),
    };
  };
  const setVsCode = () => {
    (globalThis as any).acquireVsCodeApi = () => ({
      postMessage(message: any) {
        if (message?.type !== 'request') return;
        const entry = { id: message.id, method: message.method, args: message.args ?? {} };
        requests.push(entry);
        if (entry.method === 'agent_send_prompt') {
          const list = deferred.get(entry.method) ?? [];
          list.push({ ...entry, resolve: (result) => respond(entry.id, result) });
          deferred.set(entry.method, list);
          return;
        }
        const results: Record<string, unknown> = {
          agent_get_status: { state: 'ready', workspace: '/workspace', binary: '/bin/opencode', version: '2.6.7', port: 1234 },
          agent_list_sessions: { data: [{ id: 's1', title: 'Test', agent: 'build', model: { id: 'nemo', providerID: '9router', variant: 'high' }, location: { directory: '/workspace' }, time: { created: 1, updated: 2 } }] },
          agent_list_agents: { data: [] },
          agent_list_commands: { data: [] },
          agent_list_models: { data: [] },
          agent_get_default_model: { data: null },
          agent_list_providers: { data: [] },
          agent_list_forms: { data: [] },
          agent_list_inbox: { data: [{ id: 'inbox-1' }] },
          agent_list_permissions: { data: [] },
          agent_get_context_usage: { data: null },
          agent_get_messages: { data: [] },
          agent_cancel_inbox: null,
          agent_abort_session: { data: { interrupted: true } },
          agent_list_active_sessions: { data: {} },
          agent_list_shells: { data: [] },
          agent_delete_shell: null,
        };
        setTimeout(() => respond(entry.id, results[entry.method] ?? {}), 0);
      },
      getState() {},
      setState() {},
    });
  };
  return { setWindow, setStorage, setVsCode, requests, deferred, sendEvent, respond };
}

test('rapid idle event does not leave streaming stuck; stop cancels inbox', async () => {
  const host = setupHost();
  host.setWindow();
  host.setStorage();
  host.setVsCode();
  const controller = await import('../webview/src/lib/agent/controller');
  const stores = await import('../webview/src/stores/agent');
  await controller.initializeAgent();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(stores.agentStore.getState().status.state, 'ready');

  const sending = controller.sendPrompt('سلام');
  await new Promise((resolve) => setTimeout(resolve, 20));
  host.sendEvent({ type: 'session.execution.started', data: { sessionID: 's1' } });
  host.sendEvent({ type: 'session.idle', data: { sessionID: 's1' } });
  const pending = host.deferred.get('agent_send_prompt')?.shift();
  assert.ok(pending);
  pending.resolve({ data: {} });
  const okay = await sending;
  assert.equal(okay, true);
  assert.equal(stores.agentStore.getState().streaming, false);

  const second = controller.sendPrompt('پیام دوم');
  await new Promise((resolve) => setTimeout(resolve, 20));
  const secondRequest = host.deferred.get('agent_send_prompt')?.shift();
  assert.ok(secondRequest);
  assert.equal(secondRequest.args.extra, null);
  secondRequest.resolve({ data: {} });
  assert.equal(await second, true);

  await controller.abortCurrentSession();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const methods = host.requests.map((request) => request.method);
  assert.ok(methods.includes('agent_abort_session'));
  assert.ok(methods.includes('agent_cancel_inbox'));
  assert.equal(stores.agentStore.getState().streaming, false);
  assert.equal(stores.agentStore.getState().sessionRecovery.s1, 'aborted');

  host.sendEvent({ type: 'session.execution.interrupted', data: { sessionID: 's1' } });
  assert.equal(stores.agentStore.getState().sessionRecovery.s1, 'interrupted');
  host.sendEvent({ type: 'session.execution.started', data: { sessionID: 's1' } });
  assert.equal(stores.agentStore.getState().sessionRecovery.s1, undefined);
  host.sendEvent({ type: 'session.error', data: { sessionID: 's1', error: 'boom' } });
  assert.equal(stores.agentStore.getState().sessionRecovery.s1, 'error');
  host.sendEvent({ type: 'session.execution.succeeded', data: { sessionID: 's1' } });
  assert.equal(stores.agentStore.getState().sessionRecovery.s1, undefined);

  await new Promise((resolve) => setTimeout(resolve, 250));

  host.sendEvent({
    type: 'session.shell.started',
    data: {
      sessionID: 's1',
      shell: { id: 'sh1', status: 'running', command: 'sleep 30', time: { started: Date.now() } },
    },
  });
  assert.equal(stores.agentStore.getState().runningShells.length, 1);
  assert.equal(stores.agentStore.getState().runningShells[0].sessionID, 's1');

  await controller.killShell('sh1');
  assert.ok(host.requests.some((request) => request.method === 'agent_delete_shell'));
  assert.equal(stores.agentStore.getState().runningShells.length, 0);

  host.sendEvent({
    type: 'session.shell.started',
    data: {
      sessionID: 's1',
      shell: { id: 'sh2', status: 'running', command: 'sleep 60', time: { started: Date.now() } },
    },
  });
  assert.equal(stores.agentStore.getState().runningShells.length, 1);
  host.sendEvent({
    type: 'session.shell.ended',
    data: {
      sessionID: 's1',
      shell: { id: 'sh2', status: 'killed', command: 'sleep 60' },
      output: { output: '', cursor: 0, size: 0, truncated: false },
    },
  });
  assert.equal(stores.agentStore.getState().runningShells.length, 0);

  host.sendEvent({
    type: 'shell.created',
    data: {
      info: {
        id: 'sh3',
        status: 'running',
        command: 'sleep 90',
        metadata: { sessionID: 's1' },
        time: { started: Date.now() },
      },
    },
  });
  assert.equal(stores.agentStore.getState().runningShells.find((shell) => shell.id === 'sh3')?.sessionID, 's1');

  host.sendEvent({
    type: 'shell.created',
    data: {
      info: { id: 'sh3', status: 'running', command: 'sleep 90' },
    },
  });
  assert.equal(stores.agentStore.getState().runningShells.find((shell) => shell.id === 'sh3')?.sessionID, 's1');

  host.sendEvent({
    type: 'shell.created',
    data: {
      info: {
        id: 'sh4',
        status: 'running',
        command: 'sleep 120',
        metadata: { sessionID: 's2' },
        time: { started: Date.now() },
      },
    },
  });
  assert.equal(stores.agentStore.getState().runningShells.find((shell) => shell.id === 'sh4')?.sessionID, 's2');
  const { shellsForSession } = await import('../webview/src/lib/agent/operations');
  const liveShells = stores.agentStore.getState().runningShells;
  assert.deepEqual(shellsForSession(liveShells, 's1').map((shell) => shell.id), ['sh3']);
  assert.deepEqual(shellsForSession(liveShells, 's2').map((shell) => shell.id), ['sh4']);
  assert.deepEqual(shellsForSession(liveShells, null), []);
  host.sendEvent({ type: 'shell.exited', data: { id: 'sh4', exit: 0, status: 'exited' } });
  host.sendEvent({ type: 'shell.exited', data: { id: 'sh3', exit: 0, status: 'exited' } });
  assert.equal(stores.agentStore.getState().runningShells.length, 0);

  host.sendEvent({
    type: 'session.created',
    data: {
      info: {
        id: 'c1',
        parentID: 's1',
        agent: 'explore',
        title: 'Child task',
        location: { directory: '/workspace' },
        time: { created: 1, updated: 2 },
      },
    },
  });
  assert.ok(stores.agentStore.getState().childSessions.some((session) => session.id === 'c1'));
  assert.ok(!stores.agentStore.getState().sessions.some((session) => session.id === 'c1'));

  controller.openChildSession('c1');
  assert.equal(stores.agentStore.getState().viewingSessionId, 'c1');
  await new Promise((resolve) => setTimeout(resolve, 20));
  controller.closeChildSession();
  assert.equal(stores.agentStore.getState().viewingSessionId, null);

  host.sendEvent({ type: 'session.execution.started', data: { sessionID: 'c1' } });
  assert.equal(stores.agentStore.getState().activeSessions.c1, 'running');
  await controller.stopChildSession('c1');
  assert.ok(
    host.requests.some(
      (request) => request.method === 'agent_abort_session' && request.args.sessionId === 'c1'
    )
  );
  assert.equal(stores.agentStore.getState().activeSessions.c1, undefined);
  controller.disposeAgentController();
});
