'use client';

import { useEffect, useRef, useState } from 'react';
import {
  IconDownload,
  IconSearch,
  IconTrash,
  IconStar,
  IconUsers,
  IconPower,
  IconPlayerStop,
  IconSettings,
  IconRefresh,
  IconExternalLink,
  IconArrowUp,
} from '@tabler/icons-react';
import { extensionCommands, sessionCommands } from '../lib/contracts/commands';
import {
  collectRepoCategories,
  filterRepoExtensions,
  repoExtensionId,
  repoUpdateMap,
  repoUpdatesCount,
  type RepoMarketplaceCatalog,
  type RepoMarketplaceExtension,
} from '../lib/repo-marketplace';
import { executeCommand } from '../lib/command-dispatcher';
import { open } from '../lib/tauri';
import { pushEscapeLayer } from '../lib/escape-stack';
import './ExtensionGallery.css';

export interface ExtensionGalleryProps {
  visible?: boolean;
  onClose: () => void;
}

interface MarketplaceExtension {
  publisher: string;
  name: string;
  display_name: string;
  version: string;
  description: string | null;
  install_count: number;
  rating: number;
  rating_count: number;
  icon_url: string | null;
}

interface InstalledExtension {
  id: string;
  name: string;
  displayName?: string | null;
  version: string;
  publisher: string;
  description: string | null;
  path: string;
  contributes?: {
    configuration?: unknown;
  } | null;
}

function hasExtensionConfiguration(extension: InstalledExtension): boolean {
  const configuration = extension.contributes?.configuration;
  if (!configuration) return false;
  const entries = Array.isArray(configuration) ? configuration : [configuration];
  return entries.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const properties = (entry as { properties?: unknown }).properties;
    return Boolean(
      properties &&
        typeof properties === 'object' &&
        !Array.isArray(properties) &&
        Object.keys(properties).length > 0
    );
  });
}

interface VscodeExtensionCandidate {
  id: string;
  publisher: string;
  name: string;
  displayName?: string | null;
  version: string;
  description: string | null;
  installedVersion?: string | null;
  updateAvailable: boolean;
}

export default function ExtensionGallery({ visible = false, onClose }: ExtensionGalleryProps) {
  const [activeTab, setActiveTab] = useState<'marketplace' | 'installed'>('marketplace');
  const [searchQuery, setSearchQuery] = useState('');
  const [marketplaceExtensions, setMarketplaceExtensions] = useState<MarketplaceExtension[]>([]);
  const [installedExtensions, setInstalledExtensions] = useState<InstalledExtension[]>([]);
  const [activeExtensionIds, setActiveExtensionIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [installingExt, setInstallingExt] = useState<string | null>(null);
  const [marketplaceSource, setMarketplaceSource] = useState<'mrcode' | 'vscode'>('mrcode');
  const [repoCatalog, setRepoCatalog] = useState<RepoMarketplaceCatalog | null>(null);
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [repoSearchQuery, setRepoSearchQuery] = useState('');
  const [repoCategory, setRepoCategory] = useState<string | null>(null);
  const [updatesOnly, setUpdatesOnly] = useState(false);
  const [togglingExt, setTogglingExt] = useState<string | null>(null);
  const [uninstallingExt, setUninstallingExt] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [installingVsix, setInstallingVsix] = useState(false);
  const [vscodeImportOpen, setVscodeImportOpen] = useState(false);
  const [vscodeCandidates, setVscodeCandidates] = useState<VscodeExtensionCandidate[]>([]);
  const [selectedVscodeIds, setSelectedVscodeIds] = useState<Set<string>>(() => new Set());
  const [vscodeFilter, setVscodeFilter] = useState('');
  const [loadingVscodeCandidates, setLoadingVscodeCandidates] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  async function loadInstalledExtensions() {
    try {
      setInstalledExtensions(await extensionCommands.list<InstalledExtension>());
    } catch (e) {
      console.warn('Failed to load installed extensions:', e);
    }

    try {
      const state = await sessionCommands.getState<{ active_extensions: { id: string }[] }>();
      setActiveExtensionIds(
        new Set((state.active_extensions || []).map((ext: { id: string }) => ext.id))
      );
    } catch {
      setActiveExtensionIds(new Set());
    }
  }

  async function loadRepoCatalog(forceRefresh = true) {
    setRepoLoading(true);
    setRepoError(null);
    try {
      const catalog = await extensionCommands.listRepoMarketplace<RepoMarketplaceCatalog>(
        forceRefresh
      );
      setRepoCatalog(catalog);
    } catch (e) {
      const message = `Failed to load MRCode marketplace: ${e}`;
      setRepoError(message);
      console.error(message);
    } finally {
      setRepoLoading(false);
    }
  }

  useEffect(() => {
    if (visible) {
      void loadInstalledExtensions();
      void loadRepoCatalog(true);
    }
  }, [visible]);

  async function searchMarketplace() {
    if (!searchQuery.trim()) return;

    setLoading(true);
    setError(null);

    try {
      setMarketplaceExtensions(
        await extensionCommands.searchMarketplace<MarketplaceExtension>(searchQuery)
      );
    } catch (e) {
      const message = `Search failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setLoading(false);
    }
  }

  function openExtensionSettings(extensionId: string) {
    onClose();
    void executeCommand('workbench.action.openSettings', [`@ext:${extensionId}`]);
  }

  async function toggleExtension(extensionId: string) {
    setTogglingExt(extensionId);
    try {
      const isActive = activeExtensionIds.has(extensionId);
      if (isActive) {
        await sessionCommands.unloadExtension(extensionId);
      } else {
        await sessionCommands.loadExtension(extensionId);
      }
      setActiveExtensionIds((prev) => {
        const next = new Set(prev);
        if (isActive) {
          next.delete(extensionId);
        } else {
          next.add(extensionId);
        }
        return next;
      });
    } catch (e) {
      const message = `Toggle failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setTogglingExt(null);
    }
  }

  async function installRepoExtension(ext: RepoMarketplaceExtension) {
    const extId = repoExtensionId(ext);
    const wasInstalled = Boolean(ext.installed_version);
    setInstallingExt(extId);
    setNotice(null);
    try {
      await extensionCommands.installRepoMarketplace(ext.publisher, ext.name, ext.version);
      await loadInstalledExtensions();
      await loadRepoCatalog(true);
      setError(null);
      setNotice(
        wasInstalled
          ? `Updated ${ext.display_name} to v${ext.version}`
          : `Installed ${ext.display_name} v${ext.version}`
      );
    } catch (e) {
      const message = `${wasInstalled ? 'Update' : 'Install'} failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setInstallingExt(null);
    }
  }

  async function installExtension(ext: MarketplaceExtension) {
    const extId = `${ext.publisher}.${ext.name}`;
    setInstallingExt(extId);

    try {
      await extensionCommands.installFromMarketplace(ext.publisher, ext.name, ext.version);

      await loadInstalledExtensions();
      setError(null);
    } catch (e) {
      const message = `Install failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setInstallingExt(null);
    }
  }

  async function uninstallExtension(extensionId: string) {
    setUninstallingExt(extensionId);
    try {
      await extensionCommands.uninstall(extensionId);
      await loadInstalledExtensions();
      setError(null);
    } catch (e) {
      const message = `Uninstall failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setUninstallingExt(null);
    }
  }

  async function installFromVsix() {
    try {
      const selected = await open({
        multiple: false,
        title: 'Install Extension from VSIX',
        filters: [{ name: 'VSIX Extension', extensions: ['vsix'] }],
      });
      const vsixPath = Array.isArray(selected) ? selected[0] : selected;
      if (!vsixPath || typeof vsixPath !== 'string') return;

      setInstallingVsix(true);
      setNotice(null);
      const installed = await extensionCommands.installFromVsix<InstalledExtension>(vsixPath);
      const title = installed.displayName || installed.name;
      let activated = false;
      try {
        await sessionCommands.loadExtension(installed.id);
        activated = true;
      } catch (enableError) {
        console.warn('Installed extension but failed to enable it:', enableError);
      }
      await loadInstalledExtensions();
      setError(null);
      setNotice(
        activated
          ? `Installed and enabled ${title}`
          : `Installed ${title}. Click Enable to activate it.`
      );
    } catch (e) {
      const message = `Install failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setInstallingVsix(false);
    }
  }

  async function openVscodeImport() {
    setVscodeImportOpen(true);
    setVscodeFilter('');
    setSelectedVscodeIds(new Set());
    setNotice(null);
    setError(null);
    setLoadingVscodeCandidates(true);
    try {
      const candidates =
        await extensionCommands.listVscodeExtensions<VscodeExtensionCandidate>();
      setVscodeCandidates(Array.isArray(candidates) ? candidates : []);
    } catch (e) {
      const message = `Failed to list VS Code extensions: ${e}`;
      setError(message);
      setVscodeCandidates([]);
      console.error(message);
    } finally {
      setLoadingVscodeCandidates(false);
    }
  }

  function closeVscodeImport() {
    if (importing) return;
    setVscodeImportOpen(false);
    setSelectedVscodeIds(new Set());
    setVscodeFilter('');
  }

  function toggleVscodeCandidate(id: string) {
    setSelectedVscodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function selectAllVisibleVscodeCandidates() {
    setSelectedVscodeIds((prev) => {
      const next = new Set(prev);
      for (const candidate of filteredVscodeCandidates) {
        next.add(candidate.id);
      }
      return next;
    });
  }

  async function importSelectedFromVscode() {
    if (selectedVscodeIds.size === 0) return;
    setImporting(true);
    setNotice(null);
    try {
      const importedRaw = await extensionCommands.importVscodeExtensions([...selectedVscodeIds]);
      const imported = Array.isArray(importedRaw) ? importedRaw : [];
      await loadInstalledExtensions();
      setVscodeImportOpen(false);
      setSelectedVscodeIds(new Set());
      setVscodeFilter('');
      setError(null);
      setNotice(
        imported.length > 0
          ? `Imported or updated ${imported.length} extension(s) from VS Code`
          : 'Nothing imported: selected extensions are already up to date'
      );
    } catch (e) {
      const message = `Import failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setImporting(false);
    }
  }

  const filteredVscodeCandidates = vscodeCandidates.filter((candidate) => {
    const query = vscodeFilter.trim().toLowerCase();
    if (!query) return true;
    return `${candidate.id} ${candidate.displayName ?? ''} ${candidate.description ?? ''}`
      .toLowerCase()
      .includes(query);
  });

  const repoExtensions = repoCatalog?.extensions ?? [];
  const repoCategories = collectRepoCategories(repoExtensions);
  const filteredRepoExtensions = filterRepoExtensions(
    repoExtensions,
    repoSearchQuery,
    repoCategory,
    updatesOnly
  );
  const repoUpdates = repoUpdatesCount(repoExtensions);
  const installedUpdateMap = repoUpdateMap(repoExtensions);

  function isInstalled(ext: MarketplaceExtension): boolean {
    const extId = `${ext.publisher}.${ext.name}`;
    return installedExtensions.some((installed) => installed.id === extId);
  }

  function formatNumber(num: number): string {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return num.toString();
  }

  function handleKeyPress(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      void searchMarketplace();
    }
  }

  useEffect(() => {
    if (!visible) return;
    return pushEscapeLayer(() => {
      if (vscodeImportOpen) {
        if (!importing) closeVscodeImport();
        return;
      }
      onCloseRef.current();
    });
  }, [visible, vscodeImportOpen, importing]);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      if (vscodeImportOpen && !importing) {
        closeVscodeImport();
        return;
      }
      onCloseRef.current();
    }
  }

  if (!visible) return null;

  return (
    <div className="gallery-overlay" onClick={handleOverlayClick} role="presentation" tabIndex={-1}>
      <div
        className="extension-gallery"
        role="dialog"
        aria-modal="true"
        aria-label="Extensions gallery"
      >
        <div className="gallery-header">
          <h2>Extensions</h2>
          <div className="tabs">
            <button
              className={activeTab === 'marketplace' ? 'active' : ''}
              onClick={() => setActiveTab('marketplace')}
            >
              Marketplace
              {repoUpdates > 0 && <span className="tab-count">{repoUpdates}</span>}
            </button>
            <button
              className={activeTab === 'installed' ? 'active' : ''}
              onClick={() => {
                setActiveTab('installed');
                void loadInstalledExtensions();
              }}
            >
              Installed ({installedExtensions.length})
            </button>
          </div>
        </div>

        {error && <div className="error-banner">{error}</div>}
        {notice && <div className="info-banner">{notice}</div>}

        {activeTab === 'marketplace' && (
          <>
            <div className="marketplace-source-bar">
              <div className="source-switch" role="tablist" aria-label="Marketplace source">
                <button
                  role="tab"
                  aria-selected={marketplaceSource === 'mrcode'}
                  className={marketplaceSource === 'mrcode' ? 'active' : ''}
                  onClick={() => setMarketplaceSource('mrcode')}
                >
                  MRCode Marketplace
                </button>
                <button
                  role="tab"
                  aria-selected={marketplaceSource === 'vscode'}
                  className={marketplaceSource === 'vscode' ? 'active' : ''}
                  onClick={() => setMarketplaceSource('vscode')}
                >
                  VS Code Marketplace
                </button>
              </div>
            </div>

            {marketplaceSource === 'mrcode' ? (
              <>
                {repoError && <div className="error-banner">{repoError}</div>}
                {repoCatalog?.warning && <div className="info-banner">{repoCatalog.warning}</div>}
                {repoUpdates > 0 && (
                  <div className="repo-updates-banner">
                    <IconArrowUp size={15} />
                    <span>
                      {repoUpdates} update{repoUpdates === 1 ? '' : 's'} available from MRCode
                    </span>
                    <button
                      className="btn-link"
                      onClick={() => setUpdatesOnly((value) => !value)}
                    >
                      {updatesOnly ? 'Show all' : 'Show updates'}
                    </button>
                  </div>
                )}
                <div className="repo-toolbar">
                  <div className="search-box repo-search">
                    <IconSearch size={16} />
                    <input
                      type="text"
                      placeholder="Search MRCode extensions..."
                      value={repoSearchQuery}
                      onChange={(e) => setRepoSearchQuery(e.target.value)}
                    />
                    <button
                      onClick={() => void loadRepoCatalog(true)}
                      disabled={repoLoading}
                      title="Refresh products and updates from GitHub"
                    >
                      <IconRefresh size={15} />
                      {repoLoading ? 'Refreshing...' : 'Refresh'}
                    </button>
                  </div>
                  <div className="repo-source-links">
                    {repoCatalog?.repo && (
                      <span className="repo-source-label">
                        {repoCatalog.repo}@{repoCatalog.branch}
                      </span>
                    )}
                    {repoCatalog?.source_url && (
                      <a
                        className="repo-github-link"
                        href={repoCatalog.source_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <IconExternalLink size={14} />
                        View on GitHub
                      </a>
                    )}
                  </div>
                </div>
                {repoCategories.length > 0 && (
                  <div className="category-chips" role="group" aria-label="Categories">
                    <button
                      className={`category-chip${repoCategory === null ? ' active' : ''}`}
                      onClick={() => setRepoCategory(null)}
                    >
                      All
                    </button>
                    {repoCategories.map((category) => (
                      <button
                        key={category}
                        className={`category-chip${repoCategory === category ? ' active' : ''}`}
                        onClick={() =>
                          setRepoCategory((current) => (current === category ? null : category))
                        }
                      >
                        {category}
                      </button>
                    ))}
                  </div>
                )}
                <div className="extensions-grid">
                  {repoLoading && repoExtensions.length === 0 && (
                    <div className="empty-state">
                      <p>Loading MRCode extensions from GitHub...</p>
                    </div>
                  )}

                  {!repoLoading && !repoError && repoExtensions.length === 0 && (
                    <div className="empty-state">
                      <p>No extensions with a published VSIX were found in the repository.</p>
                    </div>
                  )}

                  {repoExtensions.length > 0 && filteredRepoExtensions.length === 0 && (
                    <div className="empty-state">
                      <p>No extensions match this search or filter.</p>
                    </div>
                  )}

                  {filteredRepoExtensions.map((ext) => {
                    const extId = repoExtensionId(ext);
                    const installing = installingExt === extId;
                    return (
                      <div
                        key={extId}
                        className={`extension-card repo-extension-card${ext.update_available ? ' has-update' : ''}`}
                      >
                        {ext.icon_url ? (
                          <img src={ext.icon_url} alt={ext.display_name} className="ext-icon" />
                        ) : (
                          <div className="ext-icon-placeholder">{ext.display_name[0]}</div>
                        )}

                        <div className="ext-info">
                          <div className="ext-title-row">
                            <h3>{ext.display_name}</h3>
                            {ext.update_available && (
                              <span className="ext-badge update">Update</span>
                            )}
                            {ext.installed_version && !ext.update_available && (
                              <span className="ext-badge installed">Installed</span>
                            )}
                          </div>
                          <p className="ext-id">{extId}</p>
                          <p className="ext-description">{ext.description || 'No description'}</p>

                          {ext.categories.length > 0 && (
                            <div className="ext-tags">
                              {ext.categories.slice(0, 3).map((category) => (
                                <span key={category} className="ext-tag">
                                  {category}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="ext-actions">
                            {ext.update_available ? (
                              <button
                                className="btn-install btn-update"
                                onClick={() => void installRepoExtension(ext)}
                                disabled={installing}
                              >
                                {installing ? (
                                  'Updating...'
                                ) : (
                                  <>
                                    <IconArrowUp size={15} />
                                    Update to v{ext.version}
                                  </>
                                )}
                              </button>
                            ) : ext.installed_version ? (
                              <button className="btn-installed" disabled>
                                Installed
                              </button>
                            ) : (
                              <button
                                className="btn-install"
                                onClick={() => void installRepoExtension(ext)}
                                disabled={installing}
                              >
                                {installing ? (
                                  'Installing...'
                                ) : (
                                  <>
                                    <IconDownload size={16} />
                                    Install
                                  </>
                                )}
                              </button>
                            )}
                            <span className="ext-version">v{ext.version}</span>
                            {ext.update_available && ext.installed_version && (
                              <span className="ext-installed-version">
                                installed v{ext.installed_version}
                              </span>
                            )}
                            <a
                              className="ext-repo-link"
                              href={ext.folder_url}
                              target="_blank"
                              rel="noreferrer"
                              title="View extension on GitHub"
                            >
                              <IconExternalLink size={14} />
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="search-box">
                  <IconSearch size={16} />
                  <input
                    type="text"
                    placeholder="Search VS Code Marketplace extensions..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={handleKeyPress}
                  />
                  <button onClick={searchMarketplace} disabled={loading}>
                    {loading ? 'Searching...' : 'Search'}
                  </button>
                </div>

                <div className="extensions-grid">
                  {marketplaceExtensions.map((ext) => (
                    <div key={ext.publisher + '.' + ext.name} className="extension-card">
                      {ext.icon_url ? (
                        <img src={ext.icon_url} alt={ext.display_name} className="ext-icon" />
                      ) : (
                        <div className="ext-icon-placeholder">{ext.display_name[0]}</div>
                      )}

                      <div className="ext-info">
                        <h3>{ext.display_name}</h3>
                        <p className="ext-id">
                          {ext.publisher}.{ext.name}
                        </p>
                        <p className="ext-description">{ext.description || 'No description'}</p>

                        <div className="ext-meta">
                          <span className="meta-item">
                            <IconStar size={14} />
                            {ext.rating.toFixed(1)} ({formatNumber(ext.rating_count)})
                          </span>
                          <span className="meta-item">
                            <IconUsers size={14} />
                            {formatNumber(ext.install_count)} installs
                          </span>
                        </div>

                        <div className="ext-actions">
                          {isInstalled(ext) ? (
                            <button className="btn-installed" disabled>
                              Installed
                            </button>
                          ) : installingExt === `${ext.publisher}.${ext.name}` ? (
                            <button className="btn-installing" disabled>
                              Installing...
                            </button>
                          ) : (
                            <button className="btn-install" onClick={() => installExtension(ext)}>
                              <IconDownload size={16} />
                              Install
                            </button>
                          )}
                          <span className="ext-version">v{ext.version}</span>
                        </div>
                      </div>
                    </div>
                  ))}

                  {!loading && marketplaceExtensions.length === 0 && searchQuery && (
                    <div className="empty-state">
                      <p>No extensions found. Try a different search.</p>
                    </div>
                  )}

                  {!searchQuery && (
                    <div className="empty-state">
                      <IconSearch size={48} />
                      <p>Search for extensions from the VS Code Marketplace</p>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {activeTab === 'installed' && (
          <div className="extensions-list">
            <div className="installed-toolbar">
              <button
                className="btn-install"
                onClick={() => void installFromVsix()}
                disabled={installingVsix}
              >
                {installingVsix ? 'Installing...' : 'Install from VSIX...'}
              </button>
              <button
                className="btn-installed"
                onClick={() => void openVscodeImport()}
                disabled={importing || loadingVscodeCandidates}
              >
                {importing ? 'Importing...' : 'Import from VS Code'}
              </button>
            </div>
            {vscodeImportOpen ? (
              <div className="vscode-import-panel">
                <div className="vscode-import-header">
                  <div>
                    <h3>Select extensions to import from VS Code</h3>
                    <p>
                      Choose which installed VS Code extensions should be copied into MRCode.
                    </p>
                  </div>
                  <div className="vscode-import-actions">
                    <button
                      className="btn-installed"
                      onClick={selectAllVisibleVscodeCandidates}
                      disabled={loadingVscodeCandidates || filteredVscodeCandidates.length === 0}
                    >
                      Select all
                    </button>
                    <button
                      className="btn-uninstall"
                      onClick={() => setSelectedVscodeIds(new Set())}
                      disabled={selectedVscodeIds.size === 0 || importing}
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="vscode-import-search">
                  <IconSearch size={16} />
                  <input
                    type="text"
                    placeholder="Filter extensions..."
                    value={vscodeFilter}
                    onChange={(event) => setVscodeFilter(event.target.value)}
                  />
                </div>
                {loadingVscodeCandidates ? (
                  <div className="vscode-import-empty">Loading VS Code extensions...</div>
                ) : filteredVscodeCandidates.length === 0 ? (
                  <div className="vscode-import-empty">
                    {vscodeCandidates.length === 0
                      ? 'No VS Code extensions found in the VS Code extensions directory.'
                      : 'No extensions match this filter.'}
                  </div>
                ) : (
                  <div className="vscode-import-list">
                    {filteredVscodeCandidates.map((candidate) => {
                      const checked = selectedVscodeIds.has(candidate.id);
                      const statusLabel = candidate.installedVersion
                        ? candidate.updateAvailable
                          ? `Update ${candidate.installedVersion} -> ${candidate.version}`
                          : `Installed v${candidate.installedVersion}`
                        : 'Not installed';
                      return (
                        <label
                          key={candidate.id}
                          className={`vscode-import-item${checked ? ' selected' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleVscodeCandidate(candidate.id)}
                            disabled={importing}
                          />
                          <div className="vscode-import-item-info">
                            <div className="vscode-import-item-title">
                              <strong>{candidate.displayName || candidate.name}</strong>
                              <span className="ext-version">v{candidate.version}</span>
                              <span
                                className={`vscode-import-status${candidate.installedVersion ? ' installed' : ''}`}
                              >
                                {statusLabel}
                              </span>
                            </div>
                            <div className="ext-id">{candidate.id}</div>
                            {candidate.description && (
                              <div className="ext-description">{candidate.description}</div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
                <div className="vscode-import-footer">
                  <span>{selectedVscodeIds.size} selected</span>
                  <div className="vscode-import-footer-actions">
                    <button
                      className="btn-installed"
                      onClick={closeVscodeImport}
                      disabled={importing}
                    >
                      Cancel
                    </button>
                    <button
                      className="btn-install"
                      onClick={() => void importSelectedFromVscode()}
                      disabled={selectedVscodeIds.size === 0 || importing}
                    >
                      {importing
                        ? 'Importing...'
                        : `Import selected (${selectedVscodeIds.size})`}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
            {installedExtensions.map((ext) => {
              const repoUpdate = installedUpdateMap.get(ext.id);
              return (
              <div key={ext.id} className="installed-extension">
                <div className="ext-info">
                  <div className="ext-title-row">
                    <h3>{ext.displayName || ext.name}</h3>
                    {repoUpdate && <span className="ext-badge update">Update</span>}
                  </div>
                  <p className="ext-id">{ext.id}</p>
                  <p className="ext-description">{ext.description || 'No description'}</p>
                  <span className="ext-version">v{ext.version}</span>
                  {repoUpdate && (
                    <span className="ext-installed-version">latest v{repoUpdate.version}</span>
                  )}
                  {activeExtensionIds.has(ext.id) ? (
                    <span className="ext-status active">Active</span>
                  ) : (
                    <span className="ext-status inactive">Inactive</span>
                  )}
                </div>

                <div className="ext-actions-row">
                  {repoUpdate && (
                    <button
                      className="btn-install btn-update"
                      onClick={() => void installRepoExtension(repoUpdate)}
                      disabled={installingExt === ext.id}
                    >
                      {installingExt === ext.id ? (
                        'Updating...'
                      ) : (
                        <>
                          <IconArrowUp size={15} />
                          Update to v{repoUpdate.version}
                        </>
                      )}
                    </button>
                  )}
                  {hasExtensionConfiguration(ext) && (
                    <button
                      className="btn-settings"
                      onClick={() => openExtensionSettings(ext.id)}
                      title="Open extension settings"
                    >
                      <IconSettings size={16} />
                      Settings
                    </button>
                  )}
                  <button
                    className={`btn-toggle${activeExtensionIds.has(ext.id) ? ' enabled' : ''}`}
                    onClick={() => toggleExtension(ext.id)}
                    disabled={togglingExt === ext.id}
                    title={activeExtensionIds.has(ext.id) ? 'Disable' : 'Enable'}
                  >
                    {togglingExt === ext.id ? (
                      <span className="btn-spinner"></span>
                    ) : activeExtensionIds.has(ext.id) ? (
                      <>
                        <IconPlayerStop size={16} />
                        Disable
                      </>
                    ) : (
                      <>
                        <IconPower size={16} />
                        Enable
                      </>
                    )}
                  </button>
                  <button
                    className="btn-uninstall"
                    onClick={() => uninstallExtension(ext.id)}
                    disabled={uninstallingExt === ext.id}
                  >
                    {uninstallingExt === ext.id ? (
                      <span className="btn-spinner"></span>
                    ) : (
                      <IconTrash size={16} />
                    )}
                    {uninstallingExt === ext.id ? 'Removing...' : 'Uninstall'}
                  </button>
                </div>
              </div>
              );
            })}

            {installedExtensions.length === 0 && (
              <div className="empty-state">
                <p>No extensions installed yet.</p>
                <p>Browse the marketplace to install extensions.</p>
              </div>
            )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
