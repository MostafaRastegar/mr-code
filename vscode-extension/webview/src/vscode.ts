interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare global {
  function acquireVsCodeApi(): VsCodeApi;
  interface Window {
    __MRCODE_CONFIG__?: {
      workspaceRoot: string | null;
      binaryPath: string;
      readPermissionPolicy: string;
    };
    __MRCODE_VIEW__?: {
      kind: 'agent' | 'center';
      tab?: string;
    };
  }
}

const fallbackApi: VsCodeApi = {
  postMessage: (message: unknown) => {
    window.dispatchEvent(new CustomEvent('mrcode-post-message', { detail: message }));
  },
  getState: () => undefined,
  setState: () => {},
};

const vscode: VsCodeApi =
  typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : fallbackApi;

export interface HostConfig {
  workspaceRoot: string | null;
  binaryPath: string;
  readPermissionPolicy: string;
}

type EventHandler = (payload: any) => void;

const eventHandlers = new Map<string, Set<EventHandler>>();
interface PendingRequest {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}
const pending = new Map<number, PendingRequest>();
let nextRequestId = 1;

function handleMessage(message: any): void {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'response') {
    const pendingRequest = pending.get(message.id);
    if (!pendingRequest) return;
    pending.delete(message.id);
    if (message.error !== undefined) {
      pendingRequest.reject(new Error(String(message.error)));
    } else {
      pendingRequest.resolve(message.result);
    }
    return;
  }
  if (message.type === 'event') {
    const handlers = eventHandlers.get(String(message.event));
    if (!handlers) return;
    for (const handler of Array.from(handlers)) {
      try {
        handler(message.payload);
      } catch (error) {
        console.error('Host event handler failed', error);
      }
    }
  }
}

window.addEventListener('message', (event) => {
  if (event.data && typeof event.data === 'object' && 'type' in event.data) {
    handleMessage(event.data);
  }
});

export function request<T = any>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      vscode.postMessage({ type: 'request', id, method, args });
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function listenHost<T = any>(
  event: string,
  handler: (payload: T) => void
): () => void {
  let handlers = eventHandlers.get(event);
  if (!handlers) {
    handlers = new Set();
    eventHandlers.set(event, handlers);
  }
  const wrapped: EventHandler = (payload) => handler(payload as T);
  handlers.add(wrapped);
  return () => {
    handlers?.delete(wrapped);
  };
}

export function postHostCommand(command: string, detail: Record<string, unknown> = {}): void {
  vscode.postMessage({ type: 'host/command', command, detail });
}

export function postReady(): void {
  vscode.postMessage({ type: 'ready' });
}

export const initialState = vscode.getState();
export const setInitialState = (state: unknown): void => vscode.setState(state);

const initialConfig = window.__MRCODE_CONFIG__ ?? {
  workspaceRoot: null,
  binaryPath: '',
  readPermissionPolicy: 'ask',
};
export const initialHostConfig: HostConfig = {
  workspaceRoot: initialConfig.workspaceRoot ?? null,
  binaryPath: initialConfig.binaryPath ?? '',
  readPermissionPolicy: initialConfig.readPermissionPolicy ?? 'ask',
};
