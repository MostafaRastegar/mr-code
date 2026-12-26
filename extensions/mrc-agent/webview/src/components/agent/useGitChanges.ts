import { useEffect, useState } from 'react';
import type { AgentTabId } from './projections';
import { fetchGitChangePaths as fetchPaths } from './viewHelpers';

export function useGitChanges(
  rootPath: string | null,
  activeTab: AgentTabId,
  autoGitChanges: boolean
) {
  const [gitChangePaths, setGitChangePaths] = useState<string[]>([]);

  async function fetchGitChangePaths(): Promise<string[]> {
    const paths = await fetchPaths(rootPath);
    setGitChangePaths(paths);
    return paths;
  }

  useEffect(() => {
    if (activeTab !== 'context' || !autoGitChanges) return;
    let cancelled = false;
    void fetchPaths(rootPath).then((paths) => {
      if (!cancelled) setGitChangePaths(paths);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, autoGitChanges, rootPath]);

  return { gitChangePaths, setGitChangePaths, fetchGitChangePaths };
}
