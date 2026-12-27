let pendingQuery: string | null = null;

export function setPendingSettingsQuery(query?: string): void {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  pendingQuery = trimmed.length > 0 ? trimmed : null;
}

export function consumePendingSettingsQuery(): string | null {
  const query = pendingQuery;
  pendingQuery = null;
  return query;
}
