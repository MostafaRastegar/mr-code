import { workbenchLayoutStore } from '../stores/workbench-layout';
import { panelStore } from '../stores/panel';

function activeTerminalInstance(): Element | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector('.terminal-instance:not(.hidden)');
}

function isTerminalFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!(active instanceof Element)) return false;
  return Boolean(active.closest('.terminal-instance:not(.hidden) .terminal-wrapper'));
}

function focusTerminalNow(): boolean {
  const instance = activeTerminalInstance();
  if (!instance) return false;
  const target =
    instance.querySelector<HTMLElement>('.xterm-helper-textarea') ??
    instance.querySelector<HTMLElement>('.terminal-wrapper');
  if (!target) return false;
  target.focus();
  return true;
}

export function focusActiveTerminal(): void {
  if (focusTerminalNow()) return;
  if (typeof window === 'undefined') return;
  let attempts = 0;
  const timer = window.setInterval(() => {
    attempts += 1;
    if (focusTerminalNow() || attempts >= 20) {
      window.clearInterval(timer);
    }
  }, 25);
}

export function toggleTerminalPanel(options: { focusFirst?: boolean } = {}): void {
  const layout = workbenchLayoutStore.getState();
  if (!layout.panelVisible) {
    panelStore.set('terminal');
    workbenchLayoutStore.setPanelVisible(true);
    if (options.focusFirst) focusActiveTerminal();
    return;
  }
  if (panelStore.getState() !== 'terminal') {
    panelStore.set('terminal');
    if (options.focusFirst) focusActiveTerminal();
    return;
  }
  if (options.focusFirst && !isTerminalFocused()) {
    focusActiveTerminal();
    return;
  }
  workbenchLayoutStore.togglePanel();
}
