// Focus trap utility for modal elements
// Traps focus within an element when attached via a ref/effect
// Handles Tab/Shift+Tab cycling and registers Escape on the global layer stack

import { pushEscapeLayer } from './escape-stack';

export interface FocusTrapOptions {
  onEscape?: () => void;
}

export function focusTrap(node: HTMLElement, options?: FocusTrapOptions) {
  const focusableSelector =
    'a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])';

  let currentOptions = options;

  function getFocusableElements(): HTMLElement[] {
    return Array.from(node.querySelectorAll<HTMLElement>(focusableSelector)).filter(
      (el) => el.offsetParent !== null
    );
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;

    const focusable = getFocusableElements();
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey) {
      if (document.activeElement === first || !node.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !node.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  // Store previously focused element to restore on destroy
  const previouslyFocused = document.activeElement as HTMLElement;

  node.addEventListener('keydown', handleKeyDown);
  const releaseEscape = pushEscapeLayer(() => {
    currentOptions?.onEscape?.();
  });

  // Focus the first focusable element
  const firstFocusable = getFocusableElements()[0];
  if (firstFocusable) {
    firstFocusable.focus();
  }

  return {
    update(newOptions?: FocusTrapOptions) {
      currentOptions = newOptions;
    },
    destroy() {
      node.removeEventListener('keydown', handleKeyDown);
      releaseEscape();
      // Restore focus to previously focused element
      if (previouslyFocused) {
        previouslyFocused.focus();
      }
    }
  };
}