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
  controller.disposeAgentController();
});
