export interface WorkbenchViewDescriptor {
  id: string;
  title: string;
  kind: 'sidebar' | 'panel';
  panelId?: string;
}

export const WORKBENCH_VIEWS: WorkbenchViewDescriptor[] = [
  { id: 'search', title: 'Search', kind: 'sidebar' },
  { id: 'scm', title: 'Source Control', kind: 'sidebar' },
  { id: 'debug', title: 'Run and Debug', kind: 'sidebar' },
  { id: 'panel:problems', title: 'Problems', kind: 'panel', panelId: 'problems' },
  { id: 'panel:output', title: 'Output', kind: 'panel', panelId: 'output' },
  { id: 'panel:debug', title: 'Debug Console', kind: 'panel', panelId: 'debug' },
  { id: 'panel:git-history', title: 'Git History', kind: 'panel', panelId: 'git-history' },
];

export function panelViewKey(panelId: string): string {
  return `panel:${panelId}`;
}

export function viewDescriptor(id: string): WorkbenchViewDescriptor | undefined {
  return WORKBENCH_VIEWS.find((view) => view.id === id);
}

export function isViewInSecondary(
  viewLocations: Record<string, 'primary' | 'secondary' | 'panel'>,
  id: string
): boolean {
  return viewLocations[id] === 'secondary';
}
