const NO_WORKSPACE_KEY = '__no_workspace__';

export function normalizeWorkspaceRoot(rootPath: string | null | undefined): string {
  if (!rootPath) return NO_WORKSPACE_KEY;
  const normalized = rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
  return normalized || '/';
}

export function workspaceSessionKey(rootPath: string | null | undefined): string {
  return normalizeWorkspaceRoot(rootPath);
}
