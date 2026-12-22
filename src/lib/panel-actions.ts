import { layoutStore } from '../stores/layout';
import { panelStore } from '../stores/panel';

export function toggleTerminalPanel(): void {
  const layout = layoutStore.getState();
  const hasPanel = layout.columns.some((column) =>
    column.panes.some((pane) => pane.type === 'panel')
  );
  if (!hasPanel) {
    panelStore.set('terminal');
    layoutStore.togglePanelPane();
    return;
  }
  if (panelStore.getState() === 'terminal') {
    layoutStore.togglePanelPane();
    return;
  }
  panelStore.set('terminal');
}
