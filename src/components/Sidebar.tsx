'use client';
import { invoke, open } from '../lib/tauri';

import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';


import { workspaceStore } from '../stores/workspace';
import { editorStore } from '../stores/editor';
import {
  openWorkspaceFolder,
  removeRecentProject,
  recentProjects as recentProjectsStore,
} from '../stores/session';
import { toastStore } from '../lib/error-handler';
import { get } from '../lib/store';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import VirtualList, { type VirtualListOptions } from './VirtualList';
import type { VirtualTreeRow } from '../lib/composables/useVirtualTree';
import { isNodeLoaded, isNodeLoading, type FileNode } from '../stores/workspace';
import {
  IconFolder,
  IconFolderOpen,
  IconFile,
  IconFileText,
  IconBraces,
  IconFileCode,
  IconPalette,
  IconGlobe,
  IconSettings,
  IconChevronRight,
  IconChevronDown,
  IconLoader2,
  IconClock,
  IconX,
} from '@tabler/icons-react';
import { activeActivity } from '../lib/activity-store';
import { WindowEventName } from '../lib/contracts/events';
import ContextMenu from './ContextMenu';
import './Sidebar.css';

const DebugView = lazy(() => import('./DebugView'));
const GitView = lazy(() => import('./GitView'));
const SearchView = lazy(() => import('./SearchView'));
const ExtensionView = lazy(() => import('./ExtensionView'));
const AgentView = lazy(() => import('./AgentView'));

interface ExtensionViewInfo {
  id: string;
  title: string;
}

class PanelErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <div className="panel-loader">Failed to load panel</div>;
    }
    return this.props.children;
  }
}

function flattenTree(items: FileNode[], expandedPaths: Set<string>): VirtualTreeRow[] {
  const result: VirtualTreeRow[] = [];
  function walk(nodes: FileNode[], depth: number) {
    for (const node of nodes) {
      result.push({
        id: node.path,
        node: node,
        depth,
      });

      if (node.node_type === 'directory' && expandedPaths.has(node.path) && node.children) {
        walk(node.children, depth + 1);
      }
    }
  }
  walk(items, 0);
  return result;
}

function getIconComponent(node: FileNode, expandedPaths: Set<string>) {
  if (node.node_type === 'directory') {
    return expandedPaths.has(node.path) ? IconFolderOpen : IconFolder;
  }

  const ext = '.' + node.name.split('.').pop();
  const iconMap: Record<string, any> = {
    '.rs': IconFileCode,
    '.js': IconFileCode,
    '.ts': IconFileCode,
    '.svelte': IconFileCode,
    '.json': IconBraces,
    '.md': IconFileText,
    '.toml': IconSettings,
    '.css': IconPalette,
    '.html': IconGlobe,
  };

  return iconMap[ext] || IconFile;
}

export default function Sidebar() {
  const fileTree = useStoreSelector(workspaceStore, (s) => s.fileTree);
  const selectedFile = useStoreSelector(workspaceStore, (s) => s.selectedFile);
  const currentActivity = useStoreValue(activeActivity);
  const recentProjects = useStoreValue(recentProjectsStore);

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const [recentMenuVisible, setRecentMenuVisible] = useState(false);
  const recentMenuRef = useRef<HTMLDivElement | null>(null);
  const expandedPathsRef = useRef(expandedPaths);
  expandedPathsRef.current = expandedPaths;

  const [extensionViews, setExtensionViews] = useState<ExtensionViewInfo[]>([]);

  const flatRows = useMemo(() => flattenTree(fileTree, expandedPaths), [fileTree, expandedPaths]);

  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [contextMenuX, setContextMenuX] = useState(0);
  const [contextMenuY, setContextMenuY] = useState(0);
  const [contextMenuNode, setContextMenuNode] = useState<FileNode | null>(null);

  const treeContainerRef = useRef<HTMLDivElement | null>(null);
  const focusedRowIndexRef = useRef(-1);

  const virtualListOptions: VirtualListOptions = { itemHeight: 24, overscan: 8 };

  async function loadExtensionViews() {
    try {
      const contributions = await invoke<any[]>('get_extension_contributions');
      const views: ExtensionViewInfo[] = [];

      for (const contrib of contributions) {
        const contributes = contrib.contributes;
        if (!contributes) continue;

        if (contributes.views && typeof contributes.views === 'object') {
          for (const [, contribViews] of Object.entries(contributes.views)) {
            for (const view of contribViews as any[]) {
              views.push({
                id: view.id,
                title: view.name || contrib.extension_name,
              });
            }
          }
        }
      }

      setExtensionViews(views);
    } catch (error) {
      console.error('Failed to load extension views:', error);
    }
  }

  useEffect(() => {
    const handleRefreshWorkspace = () => {
      void refreshWorkspace();
    };

    window.addEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
    void loadExtensionViews();

    return () => {
      window.removeEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
    };
  }, []);

  useEffect(() => {
    if (!recentMenuVisible) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (recentMenuRef.current && !recentMenuRef.current.contains(event.target as Node)) {
        setRecentMenuVisible(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [recentMenuVisible]);

  function getProjectName(path: string): string {
    const trimmed = path.replace(/[\\/]+$/, '');
    return trimmed.split(/[\\/]/).pop() || path;
  }

  function showOpenError(message: string, error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    toastStore.show({
      type: 'error',
      message: `${message}: ${detail}`,
      duration: 4000,
    });
  }

  async function openFolder() {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: 'Open Folder',
      });

      if (selected && typeof selected === 'string') {
        await openWorkspaceFolder(selected);
      }
    } catch (error) {
      console.error('Failed to open folder:', error);
      showOpenError('Failed to open folder', error);
    }
  }

  async function openRecentProject(path: string) {
    try {
      await openWorkspaceFolder(path);
      setRecentMenuVisible(false);
    } catch (error) {
      console.error('Failed to open recent project:', error);
      showOpenError('Failed to open project', error);
    }
  }

  async function handleRemoveRecentProject(path: string) {
    try {
      await removeRecentProject(path);
    } catch (error) {
      console.error('Failed to remove recent project:', error);
      showOpenError('Failed to remove recent project', error);
    }
  }

  function renderRecentProjects(className: string) {
    if (recentProjects.length === 0) return null;

    return (
      <div className={className}>
        <div className="recent-projects-title">Recent Projects</div>
        {recentProjects.map((project) => (
          <div className="recent-project-item" key={project}>
            <button
              className="recent-project-open"
              onClick={() => void openRecentProject(project)}
              title={project}
            >
              <span className="recent-project-name">{getProjectName(project)}</span>
              <span className="recent-project-path">{project}</span>
            </button>
            <button
              className="recent-project-remove"
              onClick={(event) => {
                event.stopPropagation();
                void handleRemoveRecentProject(project);
              }}
              title="Remove from recent projects"
              aria-label={`Remove ${getProjectName(project)} from recent projects`}
            >
              <IconX size={14} />
            </button>
          </div>
        ))}
      </div>
    );
  }

  async function loadWorkspace(path: string) {
    try {
      const tree = await invoke<FileNode[]>('read_directory', { path });
      workspaceStore.setFileTree(
        tree.map((node) => ({
          ...node,
          dirState: node.node_type === 'directory' ? 'Collapsed' : undefined,
        }))
      );
    } catch (error) {
      console.error('Failed to load workspace:', error);
    }
  }

  async function refreshWorkspace() {
    const rootPath = get(workspaceStore).rootPath;
    if (rootPath) {
      await loadWorkspace(rootPath);
    }
  }

  async function handleRowClick(row: VirtualTreeRow) {
    if (row.node.node_type === 'directory') {
      await toggleDirectory(row.node);
    } else {
      workspaceStore.selectFile(row.node.path);
      await openFile(row.node.path);
    }
  }

  async function toggleDirectory(node: FileNode) {
    const path = node.path;
    const current = expandedPathsRef.current;
    const next = new Set(current);

    if (current.has(path)) {
      next.delete(path);
      expandedPathsRef.current = next;
      setExpandedPaths(next);
      return;
    }

    next.add(path);
    expandedPathsRef.current = next;
    setExpandedPaths(next);

    if (!isNodeLoaded(node) && !isNodeLoading(node)) {
      workspaceStore.expandDirectory(path);
    }
  }

  async function openFile(path: string) {
    try {
      const content = await invoke<string>('read_file', { path });
      const language = await invoke<string>('get_file_language', { path });
      editorStore.openFile(path, content, language);
    } catch (error) {
      console.error('Failed to open file:', error);
    }
  }

  function handleRowContextMenu(e: React.MouseEvent<HTMLButtonElement>, row: VirtualTreeRow) {
    e.preventDefault();
    setContextMenuX(e.clientX);
    setContextMenuY(e.clientY);
    setContextMenuNode(row.node);
    setContextMenuVisible(true);
  }

  function closeContextMenu() {
    setContextMenuVisible(false);
  }

  function getTreeRowElements(): HTMLButtonElement[] {
    const treeContainer = treeContainerRef.current;
    if (!treeContainer) return [];
    return Array.from(treeContainer.querySelectorAll<HTMLButtonElement>('button.tree-row'));
  }

  function handleTreeKeydown(e: React.KeyboardEvent<HTMLDivElement>) {
    const rows = getTreeRowElements();
    if (rows.length === 0) return;

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        focusedRowIndexRef.current = Math.min(focusedRowIndexRef.current + 1, rows.length - 1);
        rows[focusedRowIndexRef.current]?.focus();
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        focusedRowIndexRef.current = Math.max(focusedRowIndexRef.current - 1, 0);
        rows[focusedRowIndexRef.current]?.focus();
        break;
      }
      case 'Home': {
        e.preventDefault();
        focusedRowIndexRef.current = 0;
        rows[focusedRowIndexRef.current]?.focus();
        break;
      }
      case 'End': {
        e.preventDefault();
        focusedRowIndexRef.current = rows.length - 1;
        rows[focusedRowIndexRef.current]?.focus();
        break;
      }
      case 'Escape': {
        if (contextMenuVisible) {
          e.preventDefault();
          closeContextMenu();
        }
        break;
      }
    }
  }

  function handleRowFocus(index: number) {
    focusedRowIndexRef.current = index;
  }

  const activeExtensionView = extensionViews.find((extView) => extView.id === currentActivity);

  return (
    <>
      <div className="sidebar" role="complementary" aria-label="Sidebar">
        {currentActivity === 'explorer' ? (
          <>
            <div className="sidebar-header">
              <h3>EXPLORER</h3>
              <div className="sidebar-header-actions">
                <div className="recent-menu" ref={recentMenuRef}>
                  <button
                    className="open-folder-btn"
                    onClick={() => setRecentMenuVisible((visible) => !visible)}
                    title="Recent Projects"
                    aria-label="Recent Projects"
                    aria-expanded={recentMenuVisible}
                  >
                    <IconClock size={18} />
                  </button>
                  {recentMenuVisible && (
                    <div className="recent-dropdown">
                      {recentProjects.length > 0 ? (
                        renderRecentProjects('recent-projects-list')
                      ) : (
                        <div className="recent-projects-empty">No recent projects</div>
                      )}
                    </div>
                  )}
                </div>
                <button className="open-folder-btn" onClick={openFolder} title="Open Folder">
                  <IconFolderOpen size={18} />
                </button>
              </div>
            </div>

            <div className="sidebar-content">
              {fileTree.length === 0 ? (
                <div className="empty-state">
                  <p>No folder opened</p>
                  <button onClick={openFolder}>Open Folder</button>
                  {renderRecentProjects('recent-projects recent-projects-empty-state')}
                </div>
              ) : (
                <div
                  ref={treeContainerRef}
                  className="explorer-tree"
                  role="tree"
                  aria-label="File explorer"
                  tabIndex={0}
                  onKeyDown={handleTreeKeydown}
                >
                  <VirtualList items={flatRows} options={virtualListOptions}>
                    {(row: VirtualTreeRow, rowIndex: number) => {
                      const Icon = getIconComponent(row.node, expandedPaths);
                      const isSelected =
                        row.node.node_type === 'file' && selectedFile === row.node.path;
                      return (
                        <button
                          key={row.id}
                          className={`tree-row${isSelected ? ' selected' : ''}`}
                          style={{ paddingLeft: `${row.depth * 12 + 8}px` }}
                          role="treeitem"
                          aria-selected={isSelected}
                          aria-expanded={
                            row.node.node_type === 'directory'
                              ? expandedPaths.has(row.node.path)
                                ? 'true'
                                : 'false'
                              : undefined
                          }
                          onClick={() => handleRowClick(row)}
                          onFocus={() => handleRowFocus(rowIndex)}
                          onContextMenu={(e) => {
                            e.stopPropagation();
                            handleRowContextMenu(e, row);
                          }}
                        >
                          {row.node.node_type === 'directory' ? (
                            <span className="tree-toggle">
                              {isNodeLoading(row.node) ? (
                                <IconLoader2 size={14} className="spinning" />
                              ) : expandedPaths.has(row.node.path) ? (
                                <IconChevronDown size={14} />
                              ) : (
                                <IconChevronRight size={14} />
                              )}
                            </span>
                          ) : (
                            <span className="tree-toggle tree-toggle-file"></span>
                          )}
                          <span className="tree-icon">
                            <Icon size={16} />
                          </span>
                          <span className="tree-name">{row.node.name}</span>
                        </button>
                      );
                    }}
                  </VirtualList>
                </div>
              )}
            </div>
          </>
        ) : (
          <PanelErrorBoundary key={currentActivity}>
            <Suspense fallback={<div className="panel-loader">Loading...</div>}>
              {currentActivity === 'agent' ? (
                <AgentView />
              ) : currentActivity === 'debug' ? (
                <DebugView />
              ) : currentActivity === 'scm' ? (
                <GitView />
              ) : currentActivity === 'search' ? (
                <SearchView />
              ) : activeExtensionView ? (
                <ExtensionView
                  viewId={activeExtensionView.id}
                  title={activeExtensionView.title}
                />
              ) : null}
            </Suspense>
          </PanelErrorBoundary>
        )}
      </div>

      <ContextMenu
        visible={contextMenuVisible}
        x={contextMenuX}
        y={contextMenuY}
        location="explorer/context"
        context={{
          explorer_focused: true,
          resource_path: contextMenuNode?.path ?? '',
          resource_extension: contextMenuNode?.name.includes('.')
            ? contextMenuNode.name.split('.').pop()
            : undefined,
          custom: {
            explorerResourceIsDirectory: contextMenuNode?.node_type === 'directory',
            explorerResourceIsFile: contextMenuNode?.node_type === 'file',
          },
        }}
        onClose={closeContextMenu}
      />
    </>
  );
}
