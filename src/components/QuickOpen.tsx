'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { useStoreSelector } from '../lib/hooks';
import { get } from '../lib/store';
import { settingsStore } from '../lib/settings-store';
import { editorStore } from '../stores/editor';
import { workspaceStore } from '../stores/workspace';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import { getFileTone } from '../lib/file-tone';
import { focusTrap } from '../lib/focus-trap';
import {
  IconBraces,
  IconFile,
  IconFileCode,
  IconFileText,
  IconGlobe,
  IconPalette,
  IconSettings,
} from '@tabler/icons-react';
import './QuickOpen.css';

export interface QuickOpenProps {
  visible?: boolean;
  onClose: () => void;
}

interface FileSearchResult {
  name: string;
  path: string;
  node_type: string;
}

export default function QuickOpen({ visible = false, onClose }: QuickOpenProps) {
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);

  const [searchQuery, setSearchQuery] = useState('');
  const [filteredFiles, setFilteredFiles] = useState<FileSearchResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const inputElement = useRef<HTMLInputElement | null>(null);
  const overlayEl = useRef<HTMLDivElement | null>(null);
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  async function searchFiles(query: string) {
    if (!rootPath || query.trim() === '') {
      setFilteredFiles([]);
      return;
    }

    setIsSearching(true);
    try {
      const results = await invoke<FileSearchResult[]>('search_files', {
        query,
        rootPath,
        maxResults: 50,
      });
      setFilteredFiles(results.filter((r: FileSearchResult) => r.node_type === 'file'));
      setSelectedIndex(0);
    } catch (error) {
      console.error('Failed to search files:', error);
      setFilteredFiles([]);
    } finally {
      setIsSearching(false);
    }
  }

  useEffect(() => {
    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
      searchTimeout.current = null;
    }
    if (visible && searchQuery.trim() !== '') {
      searchTimeout.current = setTimeout(() => {
        void searchFiles(searchQuery);
      }, 150);
    } else {
      setFilteredFiles([]);
    }
    return () => {
      if (searchTimeout.current) {
        clearTimeout(searchTimeout.current);
        searchTimeout.current = null;
      }
    };
  }, [visible, searchQuery, rootPath]);

  useEffect(() => {
    if (visible) {
      setSearchQuery('');
      setFilteredFiles([]);
      setSelectedIndex(0);
      focusTimeout.current = setTimeout(() => {
        inputElement.current?.focus();
      }, 0);
    }
    return () => {
      if (focusTimeout.current) {
        clearTimeout(focusTimeout.current);
        focusTimeout.current = null;
      }
    };
  }, [visible]);

  async function openFile(file: FileSearchResult, preview: boolean = false) {
    try {
      const currentEditor = editorStore.getState();
      if (currentEditor.openFiles.has(file.path)) {
        const tab = currentEditor.tabs.find((t) => t.path === file.path);
        if (tab) {
          editorStore.switchTab(tab.id);
          onCloseRef.current();
          return;
        }
      }

      const content = await invoke<string>('read_file', { path: file.path });
      const language = await invoke<string>('get_file_language', { path: file.path });
      const usePreview =
        preview && get(settingsStore).workbench.editorEnablePreviewFromQuickOpen;

      editorStore.openFile(file.path, content, resolveLanguageForFile(file.path, language), undefined, {
        preview: usePreview,
      });
      workspaceStore.selectFile(file.path);
      onCloseRef.current();
    } catch (error) {
      console.error('Failed to open file:', error);
    }
  }

  function getRelativePath(filePath: string): string {
    if (!rootPath) return filePath;
    return filePath.replace(rootPath + '/', '');
  }

  function getFileIcon(fileName: string) {
    if (fileName.endsWith('.rs')) return IconFileCode;
    if (fileName.endsWith('.ts')) return IconFileCode;
    if (fileName.endsWith('.js')) return IconFileCode;
    if (fileName.endsWith('.svelte')) return IconFileCode;
    if (fileName.endsWith('.json')) return IconBraces;
    if (fileName.endsWith('.md')) return IconFileText;
    if (fileName.endsWith('.toml')) return IconSettings;
    if (fileName.endsWith('.css')) return IconPalette;
    if (fileName.endsWith('.html')) return IconGlobe;
    return IconFile;
  }

  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      if (!visible) return;

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((prev) => Math.min(prev + 1, filteredFiles.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(prev - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (filteredFiles[selectedIndex]) {
            void openFile(filteredFiles[selectedIndex], true);
          }
          break;
      }
    }

    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [visible, filteredFiles, selectedIndex, rootPath]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const el = overlayEl.current;
    if (!el) {
      return;
    }
    const trap = focusTrap(el, { onEscape: () => onCloseRef.current() });
    return () => trap.destroy();
  }, [visible]);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onCloseRef.current();
    }
  }

  if (!visible) {
    return null;
  }

  return (
    <div
      ref={overlayEl}
      className="quick-open-overlay"
      onClick={handleOverlayClick}
      role="presentation"
      tabIndex={-1}
    >
      <div className="quick-open" role="dialog" aria-modal="true" aria-label="Quick open">
        <div className="search-container">
          <input
            ref={inputElement}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            type="text"
            placeholder="Search files by name..."
            className="search-input"
            aria-label="Search files"
            aria-controls="quick-open-list"
          />
        </div>

        <div className="files-list" id="quick-open-list" role="listbox" aria-label="Files">
          {isSearching ? (
            <div className="no-results">Searching...</div>
          ) : filteredFiles.length === 0 ? (
            <div className="no-results">
              {searchQuery.trim() === '' ? (
                <>Type to search files</>
              ) : (
                <>No files match &quot;{searchQuery}&quot;</>
              )}
            </div>
          ) : (
            filteredFiles.map((file, index) => {
              const FileIcon = getFileIcon(file.name);
              const tone = getFileTone(file.name);
              return (
                <button
                  key={file.path}
                  className={`file-item${index === selectedIndex ? ' selected' : ''}`}
                  onClick={() => openFile(file, true)}
                  onDoubleClick={() => openFile(file, false)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  role="option"
                  aria-selected={index === selectedIndex}
                >
                  <span className={`file-icon tone-${tone}`}>
                    <FileIcon size={16} />
                  </span>
                  <div className="file-info">
                    <span className="file-name">{file.name}</span>
                    <span className="file-path">{getRelativePath(file.path)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="quick-open-footer">
          <span className="hint">
            Type to search • Up/Down to navigate • Enter to open • Esc to close
          </span>
        </div>
      </div>
    </div>
  );
}
