'use client';

import { useEffect, useRef, useState } from 'react';
import { settingsStore, type Settings } from '../lib/settings-store';
import { showConfirmPrompt } from '../stores/windowPrompt';
import { focusTrap } from '../lib/focus-trap';
import { useStoreValue } from '../lib/hooks';
import { IconX } from '@tabler/icons-react';
import { ZOOM_LEVELS, setZoom, zoomStore } from '../lib/zoom';
import { importVscodeSettings } from '../lib/settings-import';
import { settingsToVscodeJson, vscodeJsonToSettings } from '../lib/vscode-settings';
import './SettingsModal.css';

type SettingsTab = 'editor' | 'theme' | 'terminal' | 'git' | 'agent' | 'json';

const tabKeys: SettingsTab[] = ['editor', 'theme', 'terminal', 'git', 'agent', 'json'];

export interface SettingsModalProps {
  visible?: boolean;
  onClose: () => void;
}

export default function SettingsModal({ visible = false, onClose }: SettingsModalProps) {
  const storeSettings = useStoreValue(settingsStore);
  const zoom = useStoreValue(zoomStore);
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
    void import('../lib/theme')
      .then(({ themeManager }) => themeManager.getAllColorThemes())
      .then((themes) => setExtensionThemes(themes.map((theme) => ({ id: theme.id, label: theme.label }))))
      .catch(() => setExtensionThemes([]));
  }, [visible]);

  useEffect(() => {
    if (activeTab === 'json') {
      setJsonText(JSON.stringify(settingsToVscodeJson(settings), null, 2));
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

  function handleSave() {
    if (activeTab === 'json') {
      try {
        const parsed = JSON.parse(jsonText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Settings JSON must be an object');
        }
        const next = vscodeJsonToSettings(parsed, extensionThemes);
        settingsStore.set(next);
        setJsonError(null);
        onClose();
      } catch (error) {
        setJsonError(error instanceof Error ? error.message : String(error));
      }
      return;
    }
    settingsStore.set(settings);
    onClose();
  }

  async function handleImportVscodeSettings() {
    try {
      const { raw } = await importVscodeSettings(extensionThemes);
      const mergedRaw = { ...settingsToVscodeJson(settings), ...raw };
      const next = vscodeJsonToSettings(mergedRaw, extensionThemes);
      setSettings(next);
      setImportNotice(
        'Imported VS Code settings. Supported keys are applied and other keys are preserved. Review and click Save to apply.'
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
        className="settings-modal"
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
            <button
              className={`tab-btn${activeTab === 'editor' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'editor'}
              tabIndex={activeTab === 'editor' ? 0 : -1}
              onClick={() => setActiveTab('editor')}
            >
              Editor
            </button>
            <button
              className={`tab-btn${activeTab === 'theme' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'theme'}
              tabIndex={activeTab === 'theme' ? 0 : -1}
              onClick={() => setActiveTab('theme')}
            >
              Theme
            </button>
            <button
              className={`tab-btn${activeTab === 'terminal' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'terminal'}
              tabIndex={activeTab === 'terminal' ? 0 : -1}
              onClick={() => setActiveTab('terminal')}
            >
              Terminal
            </button>
            <button
              className={`tab-btn${activeTab === 'git' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'git'}
              tabIndex={activeTab === 'git' ? 0 : -1}
              onClick={() => setActiveTab('git')}
            >
              Git
            </button>
            <button
              className={`tab-btn${activeTab === 'agent' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'agent'}
              tabIndex={activeTab === 'agent' ? 0 : -1}
              onClick={() => setActiveTab('agent')}
            >
              Agent
            </button>
            <button
              className={`tab-btn${activeTab === 'json' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'json'}
              tabIndex={activeTab === 'json' ? 0 : -1}
              onClick={() => setActiveTab('json')}
            >
              JSON
            </button>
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

            {activeTab === 'agent' && (
              <>
                <h3>Agent Settings</h3>

                <div className="setting-group">
                  <label>
                    <span className="label">OpenCode Binary Path</span>
                    <input
                      type="text"
                      value={settings.agent.binaryPath}
                      placeholder="Auto-detect (opencode on PATH)"
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.agent.binaryPath = e.target.value;
                        })
                      }
                    />
                  </label>
                </div>

                <div className="setting-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.agent.prewarm}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.agent.prewarm = e.target.checked;
                        })
                      }
                    />
                    <span className="label">Start OpenCode in background when a project opens</span>
                  </label>
                </div>

                <div className="setting-group">
                  <label>
                    <span className="label">Read File Permission</span>
                    <select
                      value={settings.agent.readPermissionPolicy}
                      onChange={(e) =>
                        updateSettings((draft) => {
                          draft.agent.readPermissionPolicy = e.target
                            .value as Settings['agent']['readPermissionPolicy'];
                        })
                      }
                    >
                      <option value="ask">Ask before reading files</option>
                      <option value="allow">Allow reads automatically</option>
                    </select>
                  </label>
                </div>

                <p className="settings-hint">
                  The binary path overrides <code>OPENCODE_BINARY</code> and PATH detection.
                  OpenCode requires version 2.6 or newer. Configure providers and models in
                  OpenCode (for example with <code>opencode auth login</code>) before starting
                  the agent.
                </p>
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
                  <code>[language]</code> overrides. MRCode keys use{' '}
                  <code>mrcode.agent.*</code>. Other keys are preserved. Edit the settings as JSON
                  and click Save to apply.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="settings-footer">
          <button className="reset-btn" onClick={handleReset}>
            Reset to Defaults
          </button>
          <div className="footer-actions">
            <button className="cancel-btn" onClick={onClose}>
              Cancel
            </button>
            <button className="save-btn" onClick={handleSave}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
