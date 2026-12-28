import { workbenchLayoutStore } from '../stores/workbench-layout';
import { panelStore } from '../stores/panel';

export function toggleTerminalPanel(): void {
  const layout = workbenchLayoutStore.getState();
  if (!layout.panelVisible) {
    panelStore.set('terminal');
    workbenchLayoutStore.setPanelVisible(true);
    return;
  }
  if (panelStore.getState() === 'terminal') {
    workbenchLayoutStore.togglePanel();
    return;
  }
  panelStore.set('terminal');
}
