import type { RpcEventMessage, RpcRequestMessage, RpcResponseMessage } from '../../shared/types';

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const host = acquireVsCodeApi();

interface PendingCall {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

type EventHandler = (payload: any) => void;

class RpcClient {
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private listeners = new Map<string, Set<EventHandler>>();

  constructor() {
    window.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as RpcResponseMessage | RpcEventMessage | undefined;
      if (!message || typeof message !== 'object') return;
      if (message.type === 'response') {
        const call = this.pending.get(message.id);
        if (!call) return;
        this.pending.delete(message.id);
        if (message.ok) call.resolve(message.result);
        else call.reject(new Error(message.error || 'Request failed'));
        return;
      }
      if (message.type === 'event') {
        const handlers = this.listeners.get(message.event);
        if (!handlers) return;
        for (const handler of Array.from(handlers)) {
          try {
            handler(message.payload);
          } catch (error) {
            console.error('[db-explorer webview] event handler error', error);
          }
        }
      }
    });
  }

  request<T = unknown>(method: string, args?: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const message: RpcRequestMessage = { type: 'request', id, method, args };
      host.postMessage(message);
    });
  }

  on(event: string, handler: EventHandler): () => void {
    let handlers = this.listeners.get(event);
    if (!handlers) {
      handlers = new Set();
      this.listeners.set(event, handlers);
    }
    handlers.add(handler);
    return () => {
      const current = this.listeners.get(event);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) this.listeners.delete(event);
    };
  }
}

export const rpc = new RpcClient();
export const initialState = host.getState();
export function persistState(state: unknown): void {
  try {
    host.setState(state);
  } catch {
    // ignore
  }
}
