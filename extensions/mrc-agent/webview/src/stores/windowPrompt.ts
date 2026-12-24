import { invoke } from '../lib/tauri';

export interface ConfirmOptions {
  level?: 'info' | 'warning' | 'error';
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryLabel?: string;
}

export async function showConfirmPrompt(
  message: string,
  options: ConfirmOptions = {}
): Promise<boolean | undefined> {
  try {
    const result = await invoke<boolean | undefined>('host_confirm', {
      message,
      options,
    });
    return result;
  } catch {
    return undefined;
  }
}

export async function showAlertPrompt(
  message: string,
  options: { level?: 'info' | 'warning' | 'error'; acknowledgeLabel?: string } = {}
): Promise<void> {
  try {
    await invoke('host_confirm', {
      message,
      options: {
        level: options.level ?? 'info',
        confirmLabel: options.acknowledgeLabel ?? 'OK',
        cancelLabel: 'OK',
      },
    });
  } catch {
    // ignore
  }
}

export async function showLocalInputBox(
  prompt: string,
  options: { placeholder?: string; value?: string } = {}
): Promise<string | null> {
  try {
    const result = await invoke<string | null>('host_input', {
      prompt,
      options,
    });
    return result ?? null;
  } catch {
    return null;
  }
}
