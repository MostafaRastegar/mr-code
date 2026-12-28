export interface RepoMarketplaceExtension {
  publisher: string;
  name: string;
  display_name: string;
  version: string;
  description: string | null;
  categories: string[];
  keywords: string[];
  icon_url: string | null;
  vsix_url: string;
  folder_url: string;
  repository_url: string | null;
  installed_version: string | null;
  update_available: boolean;
}

export interface RepoMarketplaceCatalog {
  repo: string;
  branch: string;
  source_url: string;
  extensions: RepoMarketplaceExtension[];
  from_cache: boolean;
  fetched_at: number;
  warning: string | null;
}

export function repoExtensionId(extension: Pick<RepoMarketplaceExtension, 'publisher' | 'name'>): string {
  return `${extension.publisher}.${extension.name}`;
}

export function collectRepoCategories(extensions: RepoMarketplaceExtension[]): string[] {
  const categories = new Set<string>();
  for (const extension of extensions) {
    for (const category of extension.categories || []) {
      if (category) categories.add(category);
    }
  }
  return Array.from(categories).sort((left, right) => left.localeCompare(right));
}

export function filterRepoExtensions(
  extensions: RepoMarketplaceExtension[],
  query: string,
  category: string | null,
  updatesOnly: boolean
): RepoMarketplaceExtension[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return extensions.filter((extension) => {
    if (updatesOnly && !extension.update_available) return false;
    if (category && !extension.categories.includes(category)) return false;
    if (terms.length === 0) return true;
    const haystack = [
      extension.display_name,
      extension.name,
      extension.publisher,
      extension.description ?? '',
      ...(extension.categories || []),
      ...(extension.keywords || []),
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function repoUpdatesCount(extensions: RepoMarketplaceExtension[]): number {
  return extensions.filter((extension) => extension.update_available).length;
}

export function repoUpdateMap(
  extensions: RepoMarketplaceExtension[]
): Map<string, RepoMarketplaceExtension> {
  const map = new Map<string, RepoMarketplaceExtension>();
  for (const extension of extensions) {
    if (extension.update_available) map.set(repoExtensionId(extension), extension);
  }
  return map;
}
