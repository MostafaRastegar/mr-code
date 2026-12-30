import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { panelStore } from '../stores/panel';
import { workbenchLayoutStore } from '../stores/workbench-layout';
import { toggleTerminalPanel } from './panel-actions';

function renderTerminal() {
  document.body.innerHTML = `
    <div class="terminal-instance">
      <div class="terminal-wrapper">
        <textarea class="xterm-helper-textarea"></textarea>
      </div>
    </div>
  `;
  return document.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')!;
}

describe('toggleTerminalPanel', () => {
  beforeEach(() => {
    workbenchLayoutStore.setPanelVisible(true);
    panelStore.set('terminal');
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    workbenchLayoutStore.setPanelVisible(true);
    panelStore.set('terminal');
  });

  it('focuses an unfocused terminal before closing it on the next shortcut press', () => {
    const textarea = renderTerminal();
    document.body.focus();

    toggleTerminalPanel({ focusFirst: true });
    expect(workbenchLayoutStore.getState().panelVisible).toBe(true);
    expect(document.activeElement).toBe(textarea);

    toggleTerminalPanel({ focusFirst: true });
    expect(workbenchLayoutStore.getState().panelVisible).toBe(false);
  });

  it('focuses the terminal when opening or switching panels with focusFirst', () => {
    workbenchLayoutStore.setPanelVisible(false);
    const textarea = renderTerminal();
    toggleTerminalPanel({ focusFirst: true });
    expect(panelStore.getState()).toBe('terminal');
    expect(workbenchLayoutStore.getState().panelVisible).toBe(true);
    expect(document.activeElement).toBe(textarea);

    workbenchLayoutStore.setPanelVisible(true);
    panelStore.set('problems');
    document.body.focus();
    toggleTerminalPanel({ focusFirst: true });
    expect(panelStore.getState()).toBe('terminal');
    expect(document.activeElement).toBe(textarea);
  });

  it('keeps direct toggle behavior when focusFirst is not set', () => {
    renderTerminal();
    document.body.focus();
    toggleTerminalPanel();
    expect(workbenchLayoutStore.getState().panelVisible).toBe(false);
  });
});
