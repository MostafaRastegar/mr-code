// Cache workspace state for instant restore

export function cacheWorkspaceState(state: any) {
  try {
    sessionStorage.setItem('mrcode-workspace', JSON.stringify(state));
  } catch (e) {
    console.warn('Failed to cache workspace state:', e);
  }
}

export function restoreWorkspaceState(): any {
  try {
    const cached = sessionStorage.getItem('mrcode-workspace');
    return cached ? JSON.parse(cached) : null;
  } catch (e) {
    console.warn('Failed to restore workspace state:', e);
    return null;
  }
}
