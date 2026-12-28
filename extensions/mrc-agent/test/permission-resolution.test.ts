import test from 'node:test';
import assert from 'node:assert/strict';

function setupHost() {
  const handlers: Array<(event: { data: unknown }) => void> = [];
  const requests: Array<{ id: number; method: string; args: Record<string, unknown> }> = [];
  const deferred = new Map<string, Array<{ resolve: (result: unknown) => void; reject: (error: string) => void }>>();
  const overrides: Record<string, unknown> = {};
  const store = new Map<string, string>();
  const respond = (id: number, result: unknown) => {
    for (const handler of handlers) handler({ data: { type: 'response', id, result } });
  };
  const emitHostEvent = (event: string, payload: unknown) => {
    for (const handler of handlers) {
      handler({ data: { type: 'event', event, payload } });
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
        if (entry.method === 'agent_respond_permission') {
          const list = deferred.get(entry.method) ?? [];
          list.push({
            resolve: (result) => respond(entry.id, result),
            reject: (error) => {
              for (const handler of handlers) {
                handler({ data: { type: 'response', id: entry.id, error } });
              }
            },
          });
          deferred.set(entry.method, list);
          return;
        }
        const results: Record<string, unknown> = {
          agent_get_status: { state: 'ready', workspace: '/workspace', binary: '/bin/opencode', version: '2.6.7', port: 1234 },
          agent_list_sessions: { data: [{ id: 's1', title: 'Test', agent: 'build', location: { directory: '/workspace' }, time: { created: 1, updated: 2 } }] },
          agent_list_agents: { data: [] },
          agent_list_commands: { data: [] },
          agent_list_models: { data: [] },
          agent_get_default_model: { data: null },
          agent_list_providers: { data: [] },
          agent_list_forms: { data: [] },
          agent_list_inbox: { data: [] },
          agent_list_permissions: { data: [] },
          agent_get_context_usage: { data: null },
          agent_get_messages: { data: [] },
          agent_list_active_sessions: { data: {} },
          agent_list_shells: { data: [] },
        };
        setTimeout(() => respond(entry.id, entry.method in overrides ? overrides[entry.method] : results[entry.method] ?? {}), 0);
      },
      getState() {},
      setState() {},
    });
  };
  return { setWindow, setStorage, setVsCode, requests, deferred, emitHostEvent, overrides };
}

function permission(id: string, sessionID = 's1') {
  return {
    id,
    sessionID,
    action: 'edit',
    resources: ['src/main.ts'],
    message: 'Allow edit?',
  };
}

test('permission card resolution reflects the chosen decision', async () => {
  const host = setupHost();
  host.setWindow();
  host.setStorage();
  host.setVsCode();
  const controller = await import('../webview/src/lib/agent/controller');
  const stateModule = await import('../webview/src/lib/agent/controller/state');
  const stores = await import('../webview/src/stores/agent');
  await controller.initializeAgent();
  await new Promise((resolve) => setTimeout(resolve, 40));

  host.emitHostEvent('agent://permission', permission('per_1'));
  assert.equal(stores.agentStore.getState().permissions.length, 1);

  const pending = controller.respondPermission('s1', 'per_1', 'once');
  const request = host.deferred.get('agent_respond_permission')?.shift();
  assert.ok(request);
  // The resolution event may arrive before the RPC response; the decision must still be preserved.
  host.emitHostEvent('agent://permission-resolved', { requestId: 'per_1' });
  request.resolve({ data: {} });
  assert.equal(await pending, true);

  let state = stores.agentStore.getState();
  assert.equal(state.permissions.length, 0);
  assert.equal(state.permissionResolutions.length, 1);
  assert.equal(state.permissionResolutions[0].permission.id, 'per_1');
  assert.equal(state.permissionResolutions[0].decision, 'once');

  stateModule.dismissPermissionResolution('per_1');
  assert.equal(stores.agentStore.getState().permissionResolutions.length, 0);

  host.emitHostEvent('agent://permission', permission('per_2'));
  host.emitHostEvent('agent://event', {
    type: 'permission.rejected',
    data: { requestID: 'per_2' },
  });
  state = stores.agentStore.getState();
  assert.equal(state.permissions.length, 0);
  assert.equal(state.permissionResolutions.length, 1);
  assert.equal(state.permissionResolutions[0].decision, 'reject');
  stateModule.dismissPermissionResolution('per_2');

  host.emitHostEvent('agent://permission', permission('per_3'));
  const failure = controller.respondPermission('s1', 'per_3', 'always');
  const failedRequest = host.deferred.get('agent_respond_permission')?.shift();
  assert.ok(failedRequest);
  failedRequest.reject('network failed');
  assert.equal(await failure, false);
  state = stores.agentStore.getState();
  assert.equal(state.permissions.length, 1);
  assert.equal(state.permissionResolutions.length, 0);

  host.emitHostEvent('agent://permission', permission('per_4'));
  const stale = controller.respondPermission('s1', 'per_4', 'reject');
  const staleRequest = host.deferred.get('agent_respond_permission')?.shift();
  assert.ok(staleRequest);
  staleRequest.reject(
    'OpenCode API error (404): {"_tag":"PermissionNotFoundError","requestID":"per_4","message":"Permission request not found: per_4"}'
  );
  assert.equal(await stale, true);
  state = stores.agentStore.getState();
  assert.equal(state.permissions.some((item) => item.id === 'per_4'), false);
  assert.equal(state.permissionResolutions.length, 1);
  assert.equal(state.permissionResolutions[0].permission.id, 'per_4');
  assert.equal(state.permissionResolutions[0].decision, 'reject');
  assert.equal(state.error, 'network failed');

  stateModule.dismissPermissionResolution('per_3');
  stateModule.dismissPermissionResolution('per_4');

  host.emitHostEvent('agent://permission', permission('per_5'));
  assert.equal(stores.agentStore.getState().permissions.some((item) => item.id === 'per_5'), true);
  stateModule.dismissPermission('per_5');
  state = stores.agentStore.getState();
  assert.equal(state.permissions.some((item) => item.id === 'per_5'), false);
  assert.equal(state.permissionResolutions.some((item) => item.permission.id === 'per_5'), false);

  host.emitHostEvent('agent://permission', permission('per_5'));
  assert.equal(stores.agentStore.getState().permissions.some((item) => item.id === 'per_5'), false);

  host.overrides.agent_list_permissions = { data: [permission('per_5')] };
  await controller.refreshActiveSessionPermissions('s1');
  assert.equal(stores.agentStore.getState().permissions.some((item) => item.id === 'per_5'), false);

  controller.disposeAgentController();
});
