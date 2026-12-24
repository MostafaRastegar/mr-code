import { writable } from '../lib/store';

export interface WebviewOptionsState {
  enableScripts?: boolean;
  enableForms?: boolean;
  enableCommandUris?: boolean;
  localResourceRoots?: unknown[];
  portMapping?: unknown[];
  [key: string]: unknown;
}

export interface WebviewViewState {
  viewId: string;
  owner?: string | null;
  html: string;
  options?: WebviewOptionsState | null;
  visible?: boolean;
}

export interface WebviewPanelState {
  panelId: string;
  viewType: string;
  title: string;
  owner?: string | null;
  html: string;
  options?: WebviewOptionsState | null;
  visible?: boolean;
  active?: boolean;
  viewColumn?: number | null;
}

export const webviewViewsStore = writable<Record<string, WebviewViewState>>({});
export const webviewPanelsStore = writable<Record<string, WebviewPanelState>>({});

type MessageHandler = (message: unknown) => void;

const viewMessageHandlers = new Map<string, Set<MessageHandler>>();
const panelMessageHandlers = new Map<string, Set<MessageHandler>>();
const pendingViewMessages = new Map<string, unknown[]>();
const pendingPanelMessages = new Map<string, unknown[]>();

export function updateWebviewView(viewId: string, state: WebviewViewState): void {
  webviewViewsStore.update((current) => ({
    ...current,
    [viewId]: {
      ...state,
      viewId,
      html: state.html ?? '',
      options: state.options ?? {},
      visible: state.visible ?? true,
    },
  }));
}

export function removeWebviewView(viewId: string): void {
  webviewViewsStore.update((current) => {
    if (!(viewId in current)) return current;
    const next = { ...current };
    delete next[viewId];
    return next;
  });
  pendingViewMessages.delete(viewId);
}

export function updateWebviewPanel(panelId: string, state: WebviewPanelState): void {
  webviewPanelsStore.update((current) => ({
    ...current,
    [panelId]: {
      ...state,
      panelId,
      title: state.title ?? '',
      html: state.html ?? '',
      options: state.options ?? {},
      visible: state.visible ?? true,
      active: state.active ?? true,
    },
  }));
}

export function removeWebviewPanel(panelId: string): void {
  webviewPanelsStore.update((current) => {
    if (!(panelId in current)) return current;
    const next = { ...current };
    delete next[panelId];
    return next;
  });
  pendingPanelMessages.delete(panelId);
}

function subscribeMessages(
  handlers: Map<string, Set<MessageHandler>>,
  pending: Map<string, unknown[]>,
  id: string,
  handler: MessageHandler
): () => void {
  let set = handlers.get(id);
  if (!set) {
    set = new Set();
    handlers.set(id, set);
  }
  set.add(handler);
  const queued = pending.get(id);
  if (queued && queued.length > 0) {
    pending.delete(id);
    for (const message of queued) {
      try {
        handler(message);
      } catch (error) {
        console.error('[Webview] Queued message handler failed:', error);
      }
    }
  }
  return () => {
    const current = handlers.get(id);
    current?.delete(handler);
    if (current && current.size === 0) handlers.delete(id);
  };
}

function dispatchMessages(
  handlers: Map<string, Set<MessageHandler>>,
  pending: Map<string, unknown[]>,
  id: string,
  message: unknown
): void {
  const set = handlers.get(id);
  if (!set || set.size === 0) {
    const queue = pending.get(id) ?? [];
    queue.push(message);
    if (queue.length > 100) queue.shift();
    pending.set(id, queue);
    return;
  }
  for (const handler of Array.from(set)) {
    try {
      handler(message);
    } catch (error) {
      console.error('[Webview] Message handler failed:', error);
    }
  }
}

export function subscribeWebviewViewMessages(
  viewId: string,
  handler: MessageHandler
): () => void {
  return subscribeMessages(viewMessageHandlers, pendingViewMessages, viewId, handler);
}

export function dispatchWebviewViewMessage(viewId: string, message: unknown): void {
  dispatchMessages(viewMessageHandlers, pendingViewMessages, viewId, message);
}

export function subscribeWebviewPanelMessages(
  panelId: string,
  handler: MessageHandler
): () => void {
  return subscribeMessages(panelMessageHandlers, pendingPanelMessages, panelId, handler);
}

export function dispatchWebviewPanelMessage(panelId: string, message: unknown): void {
  dispatchMessages(panelMessageHandlers, pendingPanelMessages, panelId, message);
}
