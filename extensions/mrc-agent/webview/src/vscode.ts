interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare global {
  function acquireVsCodeApi(): VsCodeApi;
  interface Window {
    __MRC_AGENT_BOOTSTRAP__?: {
      kind: 'agent' | 'center';
      tab?: string;
      fullscreen?: boolean;
      host: {
        workspaceRoot: string | null;
        binaryPath: string;
        readPermissionPolicy: string;
        autoApprove?: Record<string, boolean>;
        isolateAgentProfiles?: boolean;
        agentProfiles?: Record<string, unknown>;
      };
    };
  }
}

const STATE_KEY = 'mrc-agent-webview-state';

function createFallbackApi(): VsCodeApi {
  return {
    postMessage: (message: unknown) => {
      try {
        window.parent.postMessage({ source: 'mrcode-webview', message }, '*');
      } catch (error) {
        console.error('[mrc-agent webview] Failed to post message:', error);
      }
    },
    getState: () => {
      try {
        const raw = window.localStorage.getItem(STATE_KEY);
        return raw ? JSON.parse(raw) : undefined;
      } catch {
        return undefined;
      }
    },
    setState: (state: unknown) => {
      try {
        window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
      } catch {
        // storage unavailable
      }
    },
  };
}

const api: VsCodeApi =
  typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : createFallbackApi();

export const bootstrapConfig = window.__MRC_AGENT_BOOTSTRAP__ ?? {
  kind: 'agent' as const,
  tab: 'overview',
  host: {
    workspaceRoot: null,
    binaryPath: '',
    readPermissionPolicy: 'ask',
    autoApprove: {},
  },
};

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

type EventHandler = (payload: any) => void;

const pending = new Map<number, PendingRequest>();
const eventHandlers = new Map<string, Set<EventHandler>>();
let nextRequestId = 1;

function handleMessage(message: any): void {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'response') {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error !== undefined) {
      request.reject(new Error(String(message.error)));
    } else {
      request.resolve(message.result);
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
        console.error('[mrc-agent webview] Event handler failed:', error);
      }
    }
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  let data = event.data;
  if (data && typeof data === 'object' && data.source === 'mrcode-webview-host') {
    data = data.message;
  }
  if (data && typeof data === 'object' && 'type' in data) {
    handleMessage(data);
  }
});

export function request<T = any>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      api.postMessage({ type: 'request', id, method, args });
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

export function postReady(): void {
  try {
    api.postMessage({ type: 'ready' });
  } catch {
    // ignore
  }
}
