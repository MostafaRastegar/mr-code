let pendingQuery: string | null = null;
let pendingTab: string | null = null;

export function setPendingSettingsQuery(query?: string): void {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  pendingQuery = trimmed.length > 0 ? trimmed : null;
}

export function consumePendingSettingsQuery(): string | null {
  const query = pendingQuery;
  pendingQuery = null;
  return query;
}

export function setPendingSettingsTab(tab?: string): void {
  pendingTab = tab && tab.trim().length > 0 ? tab.trim() : null;
}

export function consumePendingSettingsTab(): string | null {
  const tab = pendingTab;
  pendingTab = null;
  return tab;
}
