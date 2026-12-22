import { request } from '../vscode';

export type WindowPromptLevel = 'info' | 'warning' | 'error';

export async function showConfirmPrompt(
  message: string,
  options: {
    level?: WindowPromptLevel;
    confirmLabel?: string;
    cancelLabel?: string;
    secondaryLabel?: string;
  } = {}
): Promise<boolean | undefined> {
  return request<boolean | undefined>('host_confirm', { message, options });
}

export async function showAlertPrompt(
  message: string,
  options: { level?: WindowPromptLevel; acknowledgeLabel?: string } = {}
): Promise<void> {
  await request('host_notify', {
    type: options.level ?? 'info',
    message,
  });
}

export async function showLocalInputBox(
  prompt: string,
  options: { placeholder?: string; value?: string } = {}
): Promise<string | null> {
  return request<string | null>('host_input', { prompt, options });
}
