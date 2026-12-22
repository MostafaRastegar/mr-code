import type { EventCallback, UnlistenFn } from '@tauri-apps/api/event';

type Listener = (event: { event: string; payload: any }) => void;

const listeners = new Map<string, Set<Listener>>();

export function listenLocal<T>(event: string, handler: EventCallback<T>): UnlistenFn {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  const listener: Listener = (payload) => handler(payload as any);
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      listeners.delete(event);
    }
  };
}

export function emitLocalEvent(event: string, payload: any): void {
  const set = listeners.get(event);
  if (!set || set.size === 0) return;
  for (const listener of Array.from(set)) {
    try {
      listener({ event, payload });
    } catch (error) {
      console.error(`[Browser] Event listener failed for ${event}:`, error);
    }
  }
}
