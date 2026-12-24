import { listenHost, request } from '../vscode';

export type UnlistenFn = () => void;

export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return request<T>(command, args ?? {});
}

export async function listen<T>(
  event: string,
  handler: (event: { payload: T }) => void
): Promise<UnlistenFn> {
  return listenHost<T>(event, (payload) => handler({ payload }));
}

export function isTauriRuntime(): boolean {
  return true;
}

export async function open(options?: {
  multiple?: boolean;
  title?: string;
}): Promise<string[] | null> {
  return request<string[] | null>('host_open_dialog', {
    multiple: Boolean(options?.multiple),
    title: options?.title,
  });
}

export async function saveFileDialog(): Promise<string | null> {
  return null;
}
