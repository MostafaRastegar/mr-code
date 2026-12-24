'use client';

import { useEffect, useState } from 'react';
import {
  IconDownload,
  IconSearch,
  IconTrash,
  IconStar,
  IconUsers,
  IconPower,
  IconPlayerStop,
} from '@tabler/icons-react';
import { extensionCommands, sessionCommands } from '../lib/contracts/commands';
import { open } from '../lib/tauri';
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
  const [togglingExt, setTogglingExt] = useState<string | null>(null);
  const [uninstallingExt, setUninstallingExt] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [installingVsix, setInstallingVsix] = useState(false);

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

  useEffect(() => {
    if (visible) {
      void loadInstalledExtensions();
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

  async function importFromVscode() {
    setImporting(true);
    setNotice(null);
    try {
      const imported = await extensionCommands.importVscodeExtensions();
      await loadInstalledExtensions();
      setError(null);
      setNotice(
        imported.length > 0
          ? `Imported ${imported.length} extension(s) from VS Code`
          : 'No new extensions to import (already installed or none found)'
      );
    } catch (e) {
      const message = `Import failed: ${e}`;
      setError(message);
      console.error(message);
    } finally {
      setImporting(false);
    }
  }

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

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  if (!visible) return null;

  return (
    <div
      className="gallery-overlay"
      onClick={handleOverlayClick}
      role="presentation"
      tabIndex={-1}
    >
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
            <div className="search-box">
              <IconSearch size={16} />
              <input
                type="text"
                placeholder="Search extensions..."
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
                className="btn-install"
                onClick={() => void importFromVscode()}
                disabled={importing}
              >
                {importing ? 'Importing...' : 'Import from VS Code'}
              </button>
            </div>
            {installedExtensions.map((ext) => (
              <div key={ext.id} className="installed-extension">
                <div className="ext-info">
                  <h3>{ext.displayName || ext.name}</h3>
                  <p className="ext-id">{ext.id}</p>
                  <p className="ext-description">{ext.description || 'No description'}</p>
                  <span className="ext-version">v{ext.version}</span>
                  {activeExtensionIds.has(ext.id) ? (
                    <span className="ext-status active">Active</span>
                  ) : (
                    <span className="ext-status inactive">Inactive</span>
                  )}
                </div>

                <div className="ext-actions-row">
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
            ))}

            {installedExtensions.length === 0 && (
              <div className="empty-state">
                <p>No extensions installed yet.</p>
                <p>Browse the marketplace to install extensions.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
