interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare global {
  function acquireVsCodeApi(): VsCodeApi;
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

const STATE_KEY = 'container-tools-webview-state';

function createFallbackApi(): VsCodeApi {
  return {
    postMessage: (message: unknown) => {
      try {
        window.parent.postMessage({ source: 'mrcode-webview', message }, '*');
      } catch {
        // ignore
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
        // ignore
      }
    },
  };
}

const api: VsCodeApi =
  typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : createFallbackApi();

interface Pending {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

type EventHandler = (payload: any) => void;

const pending = new Map<number, Pending>();
const handlers = new Map<string, Set<EventHandler>>();
let nextId = 1;

function handleMessage(message: any): void {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'response') {
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error !== undefined) {
      entry.reject(new Error(String(message.error)));
    } else {
      entry.resolve(message.result);
    }
    return;
  }
  if (message.type === 'event') {
    const set = handlers.get(String(message.event));
    if (!set) return;
    for (const handler of Array.from(set)) {
      try {
        handler(message.payload);
      } catch (error) {
        console.error('[container-tools] event handler failed', error);
      }
    }
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  let data = event.data;
  if (data && typeof data === 'object' && data.source === 'mrcode-webview-host') {
    data = data.message;
  }
  handleMessage(data);
});

export function request<T = any>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = nextId++;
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

export function onEvent<T = any>(event: string, handler: (payload: T) => void): () => void {
  let set = handlers.get(event);
  if (!set) {
    set = new Set();
    handlers.set(event, set);
  }
  set.add(handler as EventHandler);
  return () => {
    set?.delete(handler as EventHandler);
  };
}

export function postReady(): void {
  try {
    api.postMessage({ type: 'ready' });
  } catch {
    // ignore
  }
}

export function getSavedState<T = any>(): T | undefined {
  try {
    return api.getState() as T | undefined;
  } catch {
    return undefined;
  }
}

export function saveState(state: unknown): void {
  try {
    api.setState(state);
  } catch {
    // ignore
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
