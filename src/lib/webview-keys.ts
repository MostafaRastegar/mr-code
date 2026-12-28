import { setWebviewInputFocused } from './command-context';

export interface ForwardedWebviewKey {
  type: 'keydown' | 'keyup';
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat?: boolean;
  isInput?: boolean;
}

export function dispatchForwardedWebviewKey(payload: ForwardedWebviewKey): boolean {
  if (typeof window === 'undefined') return false;
  if (payload.type !== 'keydown' && payload.type !== 'keyup') return false;

  setWebviewInputFocused(payload.isInput === true);

  const event = new KeyboardEvent(payload.type, {
    key: payload.key,
    code: payload.code,
    ctrlKey: payload.ctrlKey,
    shiftKey: payload.shiftKey,
    altKey: payload.altKey,
    metaKey: payload.metaKey,
    repeat: payload.repeat === true,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, '__mrcodeWebviewInput', {
    value: payload.isInput === true,
  });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
