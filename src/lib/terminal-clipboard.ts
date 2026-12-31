export interface TerminalKeyEventLike {
  type: string;
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export type TerminalClipboardAction = 'copy' | 'paste' | null;

export function terminalClipboardAction(event: TerminalKeyEventLike): TerminalClipboardAction {
  if (event.type !== 'keydown') return null;
  if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'c' || event.code === 'KeyC') return 'copy';
  if (key === 'v' || event.code === 'KeyV') return 'paste';
  return null;
}
