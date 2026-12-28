'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { settingsStore, type Settings } from '../lib/settings-store';
import { showConfirmPrompt } from '../stores/windowPrompt';
import { focusTrap } from '../lib/focus-trap';
import { useStoreValue } from '../lib/hooks';
import { IconX } from '@tabler/icons-react';
import { ZOOM_LEVELS, setZoom, zoomStore } from '../lib/zoom';
import { importVscodeSettings } from '../lib/settings-import';
import {
  flattenVscodeJson,
  settingsToVscodeJsonSparse,
  vscodeJsonToSettings,
} from '../lib/vscode-settings';
import {
  consumePendingSettingsQuery,
  consumePendingSettingsTab,
} from '../lib/settings-navigation';
import {
  buildExtensionSettingsSections,
  findExtensionSectionForQuery,
  type ExtensionSettingsSource,
} from '../lib/extension-settings';
import {
  ensureExtensionSettingsSourcesReady,
  pruneRegisteredExtensionDefaults,
  pruneUnregisteredExtensionSettings,
  syncExtensionSettingsSources,
} from '../lib/extension-settings-registry';
import { extensionCommands } from '../lib/contracts/commands';
import { installedExtensions } from '../stores/session';
import ExtensionSettingsPanel from './ExtensionSettingsPanel';
import KeyboardShortcutsPanel from './KeyboardShortcutsPanel';
import './SettingsModal.css';

type CoreSettingsTab = 'editor' | 'keybindings' | 'theme' | 'terminal' | 'git' | 'json';
type SettingsTab = CoreSettingsTab | `extension:${string}`;

const coreTabKeys: CoreSettingsTab[] = [
  'editor',
  'keybindings',
  'theme',
  'terminal',
  'git',
  'json',
];

const coreTabLabels: Record<CoreSettingsTab, string> = {
  editor: 'Editor',
  keybindings: 'Keyboard Shortcuts',
  theme: 'Theme',
  terminal: 'Terminal',
  git: 'Git',
  json: 'JSON',
};

export interface SettingsModalProps {
  visible?: boolean;
  onClose: () => void;
}

export default function SettingsModal({ visible = false, onClose }: SettingsModalProps) {
  const storeSettings = useStoreValue(settingsStore);
  const zoom = useStoreValue(zoomStore);
  const installed = useStoreValue(installedExtensions);
  const [fallbackInstalled, setFallbackInstalled] = useState<ExtensionSettingsSource[] | null>(
    null
  );
  const extensionSources = useMemo<ExtensionSettingsSource[]>(() => {
    if (installed && installed.length > 0) return installed;
    return fallbackInstalled ?? [];
  }, [installed, fallbackInstalled]);
  const extensionSections = useMemo(
    () => buildExtensionSettingsSections(extensionSources),
    [extensionSources]
  );
  const extensionTabKeys = useMemo(
    () => extensionSections.map((section) => `extension:${section.id}` as const),
    [extensionSections]
  );
  const tabKeys = useMemo<SettingsTab[]>(
    () => [...coreTabKeys, ...extensionTabKeys],
    [extensionTabKeys]
  );
  const [settings, setSettings] = useState<Settings>(() =>
    JSON.parse(JSON.stringify(storeSettings))
  );
  const [activeTab, setActiveTab] = useState<SettingsTab>('editor');
  const [extensionThemes, setExtensionThemes] = useState<Array<{ id: string; label: string }>>([]);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const activeExtensionId = activeTab.startsWith('extension:')
    ? activeTab.slice('extension:'.length)
    : null;
  const activeExtensionSection = activeExtensionId
    ? extensionSections.find((section) => section.id === activeExtensionId)
    : undefined;

  useEffect(() => {
    setSettings(JSON.parse(JSON.stringify(storeSettings)));
  }, [storeSettings]);

  useEffect(() => {
    if (!visible) return;
    const node = overlayRef.current;
    if (!node) return;

    const trap = focusTrap(node, { onEscape: () => onCloseRef.current() });
    return () => trap.destroy();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const query = consumePendingSettingsQuery();
    const pendingTab = consumePendingSettingsTab();
    if (pendingTab && tabKeys.includes(pendingTab as SettingsTab)) {
      setActiveTab(pendingTab as SettingsTab);
      setImportNotice(null);
      return;
    }
    if (!query) return;
    const section = findExtensionSectionForQuery(query, extensionSections);
    if (section) {
      setActiveTab(`extension:${section.id}`);
      setImportNotice(null);
      return;
    }
    setActiveTab('json');
    setImportNotice(`Opened settings JSON for "${query}"`);
  }, [visible, extensionSections, tabKeys]);

  useEffect(() => {
    if (!visible) return;
    if (
      activeTab.startsWith('extension:') &&
      !extensionSections.some((section) => `extension:${section.id}` === activeTab)
    ) {
      setActiveTab('editor');
    }
  }, [visible, activeTab, extensionSections]);

  useEffect(() => {
    if (!visible || (installed && installed.length > 0)) return;
    let cancelled = false;
    extensionCommands
      .list<ExtensionSettingsSource>()
      .then((sources) => {
        if (cancelled) return;
        const list = Array.isArray(sources) ? sources : [];
        setFallbackInstalled(list);
        if (list.length > 0) syncExtensionSettingsSources(list);
      })
      .catch(() => {
        if (!cancelled) setFallbackInstalled([]);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, installed]);

  useEffect(() => {
    if (!visible) return;
    void import('../lib/theme')
      .then(({ themeManager }) => themeManager.getAllColorThemes())
      .then((themes) => setExtensionThemes(themes.map((theme) => ({ id: theme.id, label: theme.label }))))
      .catch(() => setExtensionThemes([]));
  }, [visible]);

  useEffect(() => {
    if (activeTab === 'json') {
      setJsonText(JSON.stringify(settingsToVscodeJsonSparse(settings), null, 2));
      setJsonError(null);
    }
  }, [activeTab, settings]);

  function updateSettings(updater: (draft: Settings) => void) {
    setSettings((prev) => {
      const next = JSON.parse(JSON.stringify(prev)) as Settings;
      updater(next);
      return next;
    });
  }

  function setExtensionSetting(key: string, value: unknown) {
    updateSettings((draft) => {
      draft.extra[key] = value;
    });
  }

  function resetExtensionSetting(key: string) {
    updateSettings((draft) => {
      delete draft.extra[key];
    });
  }

  function resetExtensionSettings(keys: string[]) {
    updateSettings((draft) => {
      for (const key of keys) {
        delete draft.extra[key];
      }
    });
  }

  async function handleSave() {
    if (activeTab === 'json') {
      try {
        const parsed = JSON.parse(jsonText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Settings JSON must be an object');
        }
        const next = vscodeJsonToSettings(parsed, extensionThemes);
        await ensureExtensionSettingsSourcesReady();
        pruneRegisteredExtensionDefaults(next);
        pruneUnregisteredExtensionSettings(next);
        settingsStore.set(next);
        setJsonError(null);
        onClose();
      } catch (error) {
        setJsonError(error instanceof Error ? error.message : String(error));
      }
      return;
    }
    await ensureExtensionSettingsSourcesReady();
    const next = JSON.parse(JSON.stringify(settings)) as Settings;
    pruneRegisteredExtensionDefaults(next);
    pruneUnregisteredExtensionSettings(next);
    settingsStore.set(next);
    onClose();
  }

  async function handleImportVscodeSettings() {
    try {
      const { raw, skippedKeys } = await importVscodeSettings(extensionThemes);
      const mergedRaw = {
        ...settingsToVscodeJsonSparse(settings),
        ...flattenVscodeJson(raw),
      };
      const next = vscodeJsonToSettings(mergedRaw, extensionThemes);
      pruneRegisteredExtensionDefaults(next);
      pruneUnregisteredExtensionSettings(next);
      setSettings(next);
      const skipped =
        skippedKeys.length > 0
          ? ` Ignored ${skippedKeys.length} unsupported setting${skippedKeys.length === 1 ? '' : 's'} not available in MRCode: ${skippedKeys.slice(0, 5).join(', ')}${skippedKeys.length > 5 ? ', …' : ''}`
          : '';
      setImportNotice(
        `Imported VS Code settings. Supported keys and installed extension settings are applied; other keys are ignored.${skipped} Review and click Save to apply.`
      );
      setJsonError(null);
    } catch (error) {
      setImportNotice(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function handleReset() {
    const confirmed = await showConfirmPrompt('Reset all settings to defaults?', {
      level: 'warning',
      confirmLabel: 'Reset',
      cancelLabel: 'Cancel',
    });

    if (confirmed) {
      settingsStore.reset();
    }
  }

  function focusTab(tab: SettingsTab) {
    if (!modalContainerRef.current) return;
    const tabs = modalContainerRef.current.querySelectorAll<HTMLButtonElement>('.tab-btn');
    const idx = tabKeys.indexOf(tab);
    if (tabs[idx]) {
      tabs[idx].focus();
    }
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      const currentIdx = tabKeys.indexOf(activeTab);
      const nextTab = tabKeys[(currentIdx + 1) % tabKeys.length];
      setActiveTab(nextTab);
      focusTab(nextTab);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const currentIdx = tabKeys.indexOf(activeTab);
      const prevTab = tabKeys[(currentIdx - 1 + tabKeys.length) % tabKeys.length];
      setActiveTab(prevTab);
      focusTab(prevTab);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(tabKeys[0]);
      focusTab(tabKeys[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab(tabKeys[tabKeys.length - 1]);
      focusTab(tabKeys[tabKeys.length - 1]);
    }
  }

  if (!visible) return null;

  return (
    <div
      ref={overlayRef}
      className="settings-overlay"
      onClick={onClose}
    >
      <div
        ref={modalContainerRef}
        className={`settings-modal${activeTab === 'keybindings' ? ' settings-modal-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        <div className="settings-header">
          <h2>Settings</h2>
          <button className="close-btn" onClick={onClose} aria-label="Close settings">
            <IconX size={16} />
          </button>
        </div>

        <div className="settings-content">
          <div
            className="settings-sidebar"
            role="tablist"
            aria-label="Settings categories"
            tabIndex={0}
            onKeyDown={handleTabKeyDown}
          >
            {coreTabKeys.map((tab) => (
              <button
                key={tab}
                className={`tab-btn${activeTab === tab ? ' active' : ''}`}
                role="tab"
                aria-selected={activeTab === tab}
                tabIndex={activeTab === tab ? 0 : -1}
                onClick={() => setActiveTab(tab)}
              >
                {coreTabLabels[tab]}
              </button>
            ))}
            {extensionSections.length > 0 && (
              <>
                <div className="settings-sidebar-divider" role="separator" />
                <div className="settings-sidebar-heading">Extensions</div>
                {extensionSections.map((section) => {
                  const tab = `extension:${section.id}` as const;
                  return (
                    <button
                      key={section.id}
                      className={`tab-btn${activeTab === tab ? ' active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === tab}
                      tabIndex={activeTab === tab ? 0 : -1}
                      title={`${section.id}${section.enabled ? '' : ' (disabled)'}`}
                      onClick={() => setActiveTab(tab)}
                    >
                      <span className="settings-tab-label">{section.title}</span>
                      {!section.enabled && (
                        <span className="settings-tab-badge">Off</span>
                      )}
                    </button>
                  );
                })}
              </>
            )}
          </div>

          <div className="settings-panel" role="tabpanel" aria-label={`${activeTab} settings`}>
            {activeTab === 'editor' && (
              <>
                <h3>Editor Settings</h3>

                <div className="setting-group">
                  <label>
                    <span className="label">Font Size</span>
                    <input
                      type="number"
                      value={settings.editor.fontSize}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.fontSize = Number(e.target.value);
                        })
                      }
                      min="10"
                      max="24"
                    />
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Font Family</span>
                    <input
                      type="text"
                      value={settings.editor.fontFamily}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.fontFamily = e.target.value;
                        })
                      }
                    />
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Tab Size</span>
                    <input
                      type="number"
                      value={settings.editor.tabSize}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.tabSize = Number(e.target.value);
                        })
                      }
                      min="1"
                      max="8"
                    />
                  </label>
                </div>

                <div className="setting-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.editor.insertSpaces}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.insertSpaces = e.target.checked;
                        })
                      }
                    />
                    <span>Insert Spaces (instead of tabs)</span>
                  </label>
                </div>

                <div className="setting-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.editor.formatOnSave}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.formatOnSave = e.target.checked;
                        })
                      }
                    />
                    <span>Format On Save</span>
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Word Wrap</span>
                    <select
                      value={settings.editor.wordWrap}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.wordWrap = e.target.value as Settings['editor']['wordWrap'];
                        })
                      }
                    >
                      <option value="off">Off</option>
                      <option value="on">On</option>
                      <option value="wordWrapColumn">Word Wrap Column</option>
                    </select>
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Line Numbers</span>
                    <select
                      value={settings.editor.lineNumbers}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.lineNumbers = e.target
                            .value as Settings['editor']['lineNumbers'];
                        })
                      }
                    >
                      <option value="on">On</option>
                      <option value="off">Off</option>
                      <option value="relative">Relative</option>
                    </select>
                  </label>
                </div>

                <div className="setting-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.editor.minimap}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.editor.minimap = e.target.checked;
                        })
                      }
                    />
                    <span>Show Minimap</span>
                  </label>
                </div>
              </>
            )}

            {activeTab === 'keybindings' && <KeyboardShortcutsPanel />}

            {activeTab === 'theme' && (
              <>
                <h3>Theme Settings</h3>

                <div className="setting-group">
                  <label>
                    <span className="label">Color Theme</span>
                    <select
                      value={settings.theme.colorTheme}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.theme.colorTheme = e.target
                            .value as Settings['theme']['colorTheme'];
                        })
                      }
                    >
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                      <option value="high-contrast">High Contrast</option>
                      {extensionThemes.map((theme) => (
                        <option key={theme.id} value={theme.id}>
                          {theme.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Interface Zoom</span>
                    <select
                      value={zoom}
                      onChange={(e) => void setZoom(Number(e.target.value))}
                    >
                      {ZOOM_LEVELS.map((level) => (
                        <option key={level} value={level}>
                          {Math.round(level * 100)}%
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <p className="settings-hint">
                  Zoom in with Ctrl+=, zoom out with Ctrl+-, and reset with Ctrl+0 anywhere in
                  the app.
                </p>

                <div className="setting-group">
                  <button
                    className="reset-btn"
                    onClick={() => void handleImportVscodeSettings()}
                  >
                    Import from VS Code
                  </button>
                  {importNotice && <p className="settings-hint">{importNotice}</p>}
                </div>
              </>
            )}

            {activeTab === 'terminal' && (
              <>
                <h3>Terminal Settings</h3>

                <div className="setting-group">
                  <label>
                    <span className="label">Font Size</span>
                    <input
                      type="number"
                      value={settings.terminal.fontSize}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.terminal.fontSize = Number(e.target.value);
                        })
                      }
                      min="10"
                      max="24"
                    />
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Font Family</span>
                    <input
                      type="text"
                      value={settings.terminal.fontFamily}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.terminal.fontFamily = e.target.value;
                        })
                      }
                    />
                  </label>
                </div>
              </>
            )}

            {activeTab === 'git' && (
              <>
                <h3>Git Settings</h3>

                <div className="setting-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.git.autoFetch}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.git.autoFetch = e.target.checked;
                        })
                      }
                    />
                    <span>Auto Fetch</span>
                  </label>
                </div>

                <div className="setting-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.git.confirmSync}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.git.confirmSync = e.target.checked;
                        })
                      }
                    />
                    <span>Confirm before Sync</span>
                  </label>
                </div>
              </>
            )}

            {activeTab === 'json' && (
              <>
                <h3>Settings JSON</h3>
                <div className="setting-group">
                  <button
                    className="reset-btn"
                    onClick={() => void handleImportVscodeSettings()}
                  >
                    Import from VS Code
                  </button>
                  {importNotice && <p className="settings-hint">{importNotice}</p>}
                </div>
                <textarea
                  className="settings-json-editor"
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  spellCheck={false}
                />
                {jsonError && <div className="settings-json-error">{jsonError}</div>}
                <p className="settings-hint">
                  VS Code-compatible keys: <code>editor.*</code>,{' '}
                  <code>workbench.colorTheme</code>, <code>workbench.colorCustomizations</code>,{' '}
                  <code>workbench.sideBar.location</code>, <code>workbench.tree.indent</code>,{' '}
                  <code>workbench.editor.wrapTabs</code>,{' '}
                  <code>terminal.integrated.*</code>, <code>files.exclude</code>,{' '}
                  <code>files.associations</code>, <code>files.trimTrailingWhitespace</code>,{' '}
                  <code>search.exclude</code>, <code>git.autofetch</code>,{' '}
                  <code>git.confirmSync</code>, <code>json.validate.enable</code>, and{' '}
                  <code>[language]</code> overrides. Extension settings such as{' '}
                  <code>mrc-agent.*</code> are also preserved here, and each installed extension
                  has its own settings tab in the sidebar. Edit the settings as JSON and click Save
                  to apply.
                </p>
              </>
            )}

            {activeTab.startsWith('extension:') && activeExtensionSection && (
              <ExtensionSettingsPanel
                section={activeExtensionSection}
                settings={settings}
                onChange={setExtensionSetting}
                onReset={resetExtensionSetting}
                onResetAll={resetExtensionSettings}
              />
            )}
          </div>
        </div>

        {activeTab === 'keybindings' ? (
          <div className="settings-footer">
            <span className="settings-footer-note">
              Keyboard shortcut changes are saved automatically.
            </span>
            <div className="footer-actions">
              <button className="cancel-btn" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <div className="settings-footer">
            <button className="reset-btn" onClick={handleReset}>
              Reset to Defaults
            </button>
            <div className="footer-actions">
              <button className="cancel-btn" onClick={onClose}>
                Cancel
              </button>
              <button className="save-btn" onClick={() => void handleSave()}>
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
