import { extensionCommands } from './contracts/commands';
import { repoUpdatesCount, type RepoMarketplaceCatalog } from './repo-marketplace';

type UpdateListener = (count: number) => void;

let updateCount = 0;
const listeners = new Set<UpdateListener>();

export function getExtensionUpdateCount(): number {
  return updateCount;
}

export function subscribeExtensionUpdates(listener: UpdateListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setExtensionUpdateCount(count: number): void {
  const normalized = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (normalized === updateCount) return;
  updateCount = normalized;
  for (const listener of listeners) {
    listener(updateCount);
  }
}

export async function refreshExtensionUpdateCount(forceRefresh = true): Promise<number> {
  try {
    const catalog = await extensionCommands.listRepoMarketplace<RepoMarketplaceCatalog>(forceRefresh);
    setExtensionUpdateCount(repoUpdatesCount(catalog.extensions ?? []));
  } catch (error) {
    console.warn('[Marketplace] Failed to check extension updates:', error);
  }
  return updateCount;
}
