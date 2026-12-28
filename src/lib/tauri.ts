import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import {
  listen as tauriListen,
  type EventCallback,
  type UnlistenFn,
} from '@tauri-apps/api/event';
import { getCurrentWindow as tauriGetCurrentWindow, type Window } from '@tauri-apps/api/window';
import { open as tauriOpen, save as tauriSave } from '@tauri-apps/plugin-dialog';
import { browserInvoke, browserOpen, browserSaveDialog } from './browser/backend';
import { listenLocal } from './browser/events';
import { shouldRouteToRemote, invokeRemote } from './browser/remote';

export type { UnlistenFn };

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function invoke<T>(command: string, args?: any): Promise<T> {
  if (isTauriRuntime()) {
    if (shouldRouteToRemote(command, args)) {
      return invokeRemote<T>(command, args);
    }
    return tauriInvoke<T>(command, args);
  }
  return browserInvoke<T>(command, args);
}

export async function listen<T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    const unlistenTauri = await tauriListen<T>(event, handler);
    const unlistenLocalBus = listenLocal<T>(event, handler);
    return () => {
      unlistenTauri();
      unlistenLocalBus();
    };
  }
  return listenLocal<T>(event, handler);
}

const mockWindow = {
  setTitle: async () => {},
  onCloseRequested: async () => () => {},
  minimize: async () => {},
  toggleMaximize: async () => {},
  close: async () => {},
  isMaximized: async () => false,
  onResized: async () => () => {},
  startDragging: async () => {},
  startResizeDragging: async () => {},
} as unknown as Window;

export function getCurrentWindow(): Window {
  return isTauriRuntime() ? tauriGetCurrentWindow() : mockWindow;
}

export async function open(options?: any): Promise<any> {
  if (isTauriRuntime()) {
    return tauriOpen(options);
  }
  return browserOpen(options);
}

export async function saveFileDialog(options?: any): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriSave(options);
  }
  return browserSaveDialog(options);
}

export async function openExternalUrl(url: string): Promise<void> {
  const target = url.trim();
  if (!target) return;
  if (isTauriRuntime()) {
    await tauriInvoke<void>('open_external_url', { url: target });
    return;
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}
