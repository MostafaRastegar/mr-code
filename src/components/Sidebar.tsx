'use client';
import { invoke, open, isTauriRuntime } from '../lib/tauri';
import { showRemoteDialog } from '../stores/remoteDialog';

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
  IconFilePlus,
  IconFolderPlus,
  IconPencil,
  IconTrash,
  IconCopy,
  IconClipboard,
  IconRefresh,
  IconFoldDown,
  IconPlugConnected,
} from '@tabler/icons-react';
import { activeActivity } from '../lib/activity-store';
import { WindowEventName } from '../lib/contracts/events';
import { executeCommand } from '../lib/command-dispatcher';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { settingsStore } from '../lib/settings-store';
import { isExcludedByRules } from '../lib/glob';
import { explorerClipboardStore } from '../lib/explorer-clipboard';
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

function flattenTree(
  items: FileNode[],
  expandedPaths: Set<string>,
  excludeRules: Record<string, boolean> = {},
  rootPath: string | null = null
): VirtualTreeRow[] {
  const result: VirtualTreeRow[] = [];
  const normalizedRoot = rootPath ? rootPath.replace(/\\/g, '/').replace(/\/+$/, '') : null;
  const hasExcludes = Object.keys(excludeRules).length > 0;

  function isExcluded(node: FileNode): boolean {
    if (!hasExcludes || !normalizedRoot) return false;
    const normalizedPath = node.path.replace(/\\/g, '/');
    if (normalizedPath === normalizedRoot) return false;
    const relative = normalizedPath.startsWith(`${normalizedRoot}/`)
      ? normalizedPath.slice(normalizedRoot.length + 1)
      : normalizedPath;
    return isExcludedByRules(relative, excludeRules);
  }

  function walk(nodes: FileNode[], depth: number) {
    for (const node of nodes) {
      if (isExcluded(node)) continue;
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
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const currentActivity = useStoreValue(activeActivity);
  const recentProjects = useStoreValue(recentProjectsStore);
  const filesExclude = useStoreSelector(settingsStore, (s) => s.files.exclude);
  const treeIndent = useStoreSelector(settingsStore, (s) => s.workbench.treeIndent);

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const [recentMenuVisible, setRecentMenuVisible] = useState(false);
  const recentMenuRef = useRef<HTMLDivElement | null>(null);
  const expandedPathsRef = useRef(expandedPaths);
  expandedPathsRef.current = expandedPaths;

  const [extensionViews, setExtensionViews] = useState<ExtensionViewInfo[]>([]);
  const activeExtensionViewId = extensionViews.find((extView) => extView.id === currentActivity)?.id;

  useEffect(() => {
    if (!activeExtensionViewId) return;
    void import('../lib/contracts/commands').then(({ extensionCommands }) =>
      extensionCommands.triggerActivation('onView', activeExtensionViewId).catch(() => {})
    );
  }, [activeExtensionViewId]);
  const [browserMode, setBrowserMode] = useState(false);

  useEffect(() => {
    setBrowserMode(!isTauriRuntime());
  }, []);

  const flatRows = useMemo(
    () => flattenTree(fileTree, expandedPaths, filesExclude, rootPath),
    [fileTree, expandedPaths, filesExclude, rootPath]
  );

  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [contextMenuX, setContextMenuX] = useState(0);
  const [contextMenuY, setContextMenuY] = useState(0);
  const [contextMenuNode, setContextMenuNode] = useState<FileNode | null>(null);

  const treeContainerRef = useRef<HTMLDivElement | null>(null);
  const focusedRowIndexRef = useRef(-1);
  const pendingExplorerFocusRef = useRef(false);
  const clipboard = useStoreValue(explorerClipboardStore);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const selectedPathsRef = useRef(selectedPaths);
  selectedPathsRef.current = selectedPaths;
  const selectionAnchorRef = useRef(selectionAnchor);
  selectionAnchorRef.current = selectionAnchor;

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
    const handleOpenRecent = () => setRecentMenuVisible(true);
    window.addEventListener(WindowEventName.openRecent, handleOpenRecent);
    return () => window.removeEventListener(WindowEventName.openRecent, handleOpenRecent);
  }, []);

  useEffect(() => {
    const handleFocusExplorer = () => {
      pendingExplorerFocusRef.current = true;
      focusExplorerTree();
    };
    window.addEventListener(WindowEventName.focusExplorer, handleFocusExplorer);
    return () => window.removeEventListener(WindowEventName.focusExplorer, handleFocusExplorer);
  }, [flatRows, selectedFile, currentActivity]);

  useEffect(() => {
    if (currentActivity !== 'explorer' || !pendingExplorerFocusRef.current) return;
    pendingExplorerFocusRef.current = false;
    const timer = window.setTimeout(() => focusExplorerTree(), 0);
    return () => window.clearTimeout(timer);
  }, [currentActivity, flatRows, selectedFile]);

  useEffect(() => {
    const handleRefreshWorkspace = () => {
      void refreshWorkspace();
    };
    const handleCollapseAll = () => {
      const next = new Set<string>();
      expandedPathsRef.current = next;
      setExpandedPaths(next);
    };

    window.addEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
    window.addEventListener(WindowEventName.collapseAllExplorer, handleCollapseAll);
    void loadExtensionViews();

    return () => {
      window.removeEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
      window.removeEventListener(WindowEventName.collapseAllExplorer, handleCollapseAll);
    };
  }, []);

  useEffect(() => {
    if (!selectedFile) return;
    setSelectedPaths((previous) => {
      if (previous.has(selectedFile)) return previous;
      return new Set([selectedFile]);
    });
    setSelectionAnchor((previous) => previous ?? selectedFile);
  }, [selectedFile]);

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

  async function refreshWorkspace() {
    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath) return;
    const expanded = Array.from(expandedPathsRef.current).sort((a, b) => a.length - b.length);
    await workspaceStore.loadRootTree(rootPath);
    for (const path of expanded) {
      await workspaceStore.expandDirectory(path);
    }
  }

  function selectedItemsFor(path?: string, resourceType?: 'file' | 'directory') {
    const paths = new Set(selectedPathsRef.current);
    if (path) paths.add(path);
    const items: Array<{ path: string; resourceType: 'file' | 'directory' }> = [];
    for (const row of flatRows) {
      if (!paths.has(row.id)) continue;
      const type =
        row.node.node_type === 'directory'
          ? 'directory'
          : row.node.node_type === 'file'
            ? 'file'
            : 'file';
      items.push({ path: row.id, resourceType: type });
    }
    if (path && !items.some((item) => item.path === path)) {
      items.push({ path, resourceType: resourceType ?? 'file' });
    }
    return items;
  }

  function toolbarTargetArgs() {
    const paths = Array.from(selectedPathsRef.current);
    if (paths.length === 1) {
      const node = workspaceStore.findNode(get(workspaceStore).fileTree, paths[0]);
      if (node?.node_type === 'directory') {
        return [node.path, { resourceType: 'directory' }];
      }
      if (node?.node_type === 'file') {
        return [node.path, { resourceType: 'file' }];
      }
    }
    const rootPath = get(workspaceStore).rootPath;
    return rootPath ? [rootPath, { resourceType: 'directory' }] : [];
  }

  function pasteTargetArgs() {
    const target = toolbarTargetArgs();
    const path = target[0] as string | undefined;
    const details = (target[1] ?? {}) as { resourceType?: 'file' | 'directory' };
    if (path && details.resourceType === 'directory') return target;
    if (path && details.resourceType === 'file') {
      const slash = path.lastIndexOf('/');
      return [slash >= 0 ? path.slice(0, slash) : path, { resourceType: 'directory' }];
    }
    const rootPath = get(workspaceStore).rootPath;
    return rootPath ? [rootPath, { resourceType: 'directory' }] : [];
  }

  async function handleRowClick(
    row: VirtualTreeRow,
    event: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {}
  ) {
    const path = row.node.path;
    const current = selectedPathsRef.current;
    if (event.shiftKey && selectionAnchorRef.current) {
      const anchorIndex = flatRows.findIndex((entry) => entry.id === selectionAnchorRef.current);
      const rowIndex = flatRows.findIndex((entry) => entry.id === path);
      if (anchorIndex >= 0 && rowIndex >= 0) {
        const start = Math.min(anchorIndex, rowIndex);
        const end = Math.max(anchorIndex, rowIndex);
        const next = new Set(selectedPathsRef.current);
        for (let index = start; index <= end; index += 1) {
          next.add(flatRows[index].id);
        }
        setSelectedPaths(next);
        return;
      }
    }
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      setSelectedPaths(next);
      setSelectionAnchor(path);
      return;
    }
    setSelectedPaths(new Set([path]));
    setSelectionAnchor(path);
    if (row.node.node_type === 'directory') {
      await toggleDirectory(row.node);
    } else {
      workspaceStore.selectFile(path);
      await openFile(path);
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
      editorStore.openFile(path, content, resolveLanguageForFile(path, language));
    } catch (error) {
      console.error('Failed to open file:', error);
    }
  }

  function handleRowContextMenu(
    e: React.MouseEvent<HTMLElement>,
    row: VirtualTreeRow
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedPathsRef.current.has(row.node.path)) {
      const next = new Set([row.node.path]);
      setSelectedPaths(next);
      selectedPathsRef.current = next;
      setSelectionAnchor(row.node.path);
      selectionAnchorRef.current = row.node.path;
    }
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
    return Array.from(treeContainer.querySelectorAll<HTMLButtonElement>('.tree-row-main'));
  }

  function focusExplorerTree() {
    if (currentActivity !== 'explorer') return;
    const container = treeContainerRef.current;
    if (!container) return;
    let index = focusedRowIndexRef.current;
    if (index < 0 || index >= flatRows.length) {
      const selectedIndex = flatRows.findIndex(
        (row) => selectedPathsRef.current.has(row.id) || row.id === selectedFile
      );
      index = selectedIndex >= 0 ? selectedIndex : 0;
    }
    focusedRowIndexRef.current = index;
    const target =
      container.querySelector<HTMLButtonElement>(`.tree-row-main[data-row-index="${index}"]`) ??
      container.querySelector<HTMLButtonElement>('.tree-row-main');
    if (target) {
      target.focus();
    } else {
      container.focus();
    }
  }

  function focusTreeRow(rows: HTMLButtonElement[], index: number, extend: boolean) {
    const clamped = Math.max(0, Math.min(index, flatRows.length - 1));
    focusedRowIndexRef.current = clamped;
    const container = treeContainerRef.current;
    const target =
      container?.querySelector<HTMLButtonElement>(`.tree-row-main[data-row-index="${clamped}"]`) ??
      rows[clamped];
    target?.focus();
    const row = flatRows[clamped];
    if (!row) return;
    if (extend && selectionAnchorRef.current) {
      const anchorIndex = flatRows.findIndex((entry) => entry.id === selectionAnchorRef.current);
      if (anchorIndex >= 0) {
        const start = Math.min(anchorIndex, clamped);
        const end = Math.max(anchorIndex, clamped);
        const next = new Set(selectedPathsRef.current);
        for (let position = start; position <= end; position += 1) {
          next.add(flatRows[position].id);
        }
        setSelectedPaths(next);
        return;
      }
    }
    setSelectedPaths(new Set([row.id]));
    setSelectionAnchor(row.id);
  }

  function handleTreeKeydown(e: React.KeyboardEvent<HTMLDivElement>) {
    const rows = getTreeRowElements();
    if (rows.length === 0) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 'a') {
      e.preventDefault();
      const next = new Set(flatRows.map((row) => row.id));
      setSelectedPaths(next);
      setSelectionAnchor(flatRows[0]?.id ?? null);
      return;
    }
    if (mod && key === 'c') {
      const items = selectedItemsFor();
      if (items.length > 0) {
        e.preventDefault();
        void executeCommand('explorer.copy', [
          items[0].path,
          { selectedItems: items },
        ]);
      }
      return;
    }
    if (mod && key === 'v') {
      e.preventDefault();
      const activeRow = flatRows[focusedRowIndexRef.current];
      const targetNode = activeRow?.node;
      const targetArgs = targetNode
        ? targetNode.node_type === 'directory'
          ? [targetNode.path, { resourceType: 'directory' }]
          : [
              targetNode.path.slice(0, Math.max(0, targetNode.path.lastIndexOf('/'))),
              { resourceType: 'directory' },
            ]
        : pasteTargetArgs();
      void executeCommand('explorer.paste', targetArgs);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const items = selectedItemsFor();
      if (items.length > 0) {
        e.preventDefault();
        void executeCommand('file.delete', [
          items[0].path,
          { selectedItems: items },
        ]);
      }
      return;
    }
    if (e.key === 'F2' && selectedPathsRef.current.size === 1) {
      e.preventDefault();
      const path = Array.from(selectedPathsRef.current)[0];
      const node = workspaceStore.findNode(get(workspaceStore).fileTree, path);
      void executeCommand('file.rename', [
        path,
        { resourceType: node?.node_type ?? 'file' },
      ]);
      return;
    }
    if (e.key === 'Enter') {
      const activeRow = flatRows[focusedRowIndexRef.current];
      if (activeRow) {
        e.preventDefault();
        void handleRowClick(activeRow);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        focusTreeRow(rows, focusedRowIndexRef.current + 1, e.shiftKey);
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        focusTreeRow(rows, focusedRowIndexRef.current - 1, e.shiftKey);
        break;
      }
      case 'ArrowRight': {
        e.preventDefault();
        const activeRow = flatRows[focusedRowIndexRef.current];
        if (!activeRow) break;
        if (activeRow.node.node_type === 'directory') {
          if (!expandedPathsRef.current.has(activeRow.node.path)) {
            void toggleDirectory(activeRow.node);
          } else {
            const nextRow = flatRows[focusedRowIndexRef.current + 1];
            if (nextRow && nextRow.depth > activeRow.depth) {
              focusTreeRow(rows, focusedRowIndexRef.current + 1, e.shiftKey);
            }
          }
        }
        break;
      }
      case 'ArrowLeft': {
        e.preventDefault();
        const activeRow = flatRows[focusedRowIndexRef.current];
        if (!activeRow) break;
        if (
          activeRow.node.node_type === 'directory' &&
          expandedPathsRef.current.has(activeRow.node.path)
        ) {
          void toggleDirectory(activeRow.node);
        } else {
          for (let index = focusedRowIndexRef.current - 1; index >= 0; index -= 1) {
            if (flatRows[index].depth < activeRow.depth) {
              focusTreeRow(rows, index, e.shiftKey);
              break;
            }
          }
        }
        break;
      }
      case 'Home': {
        e.preventDefault();
        focusTreeRow(rows, 0, e.shiftKey);
        break;
      }
      case 'End': {
        e.preventDefault();
        focusTreeRow(rows, rows.length - 1, e.shiftKey);
        break;
      }
      case 'Escape': {
        if (contextMenuVisible) {
          e.preventDefault();
          closeContextMenu();
        } else if (selectedPathsRef.current.size > 0) {
          setSelectedPaths(new Set());
          setSelectionAnchor(null);
        }
        break;
      }
    }
  }

  function handleRowFocus(index: number) {
    focusedRowIndexRef.current = index;
  }

  const activeExtensionView = extensionViews.find((extView) => extView.id === currentActivity);
  const selectedTreeItems = flatRows
    .filter((row) => selectedPaths.has(row.id))
    .map((row) => ({
      path: row.node.path,
      resourceType: row.node.node_type,
    }));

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
                {browserMode && (
                  <button
                    className="open-folder-btn"
                    onClick={showRemoteDialog}
                    title="Remote Server"
                    aria-label="Remote Server"
                  >
                    <IconPlugConnected size={18} />
                  </button>
                )}
              </div>
            </div>

            <div className="explorer-toolbar" role="toolbar" aria-label="Explorer actions">
              <button
                className="explorer-toolbar-btn"
                title="New File"
                aria-label="New File"
                disabled={!selectedFile && !get(workspaceStore).rootPath}
                onClick={() =>
                  void executeCommand('explorer.newFile', toolbarTargetArgs())
                }
              >
                <IconFilePlus size={15} />
              </button>
              <button
                className="explorer-toolbar-btn"
                title="New Folder"
                aria-label="New Folder"
                disabled={!selectedFile && !get(workspaceStore).rootPath}
                onClick={() =>
                  void executeCommand('explorer.newFolder', toolbarTargetArgs())
                }
              >
                <IconFolderPlus size={15} />
              </button>
              <button
                className="explorer-toolbar-btn"
                title="Refresh Explorer"
                aria-label="Refresh Explorer"
                onClick={() => void refreshWorkspace()}
              >
                <IconRefresh size={15} />
              </button>
              <button
                className="explorer-toolbar-btn"
                title="Collapse All"
                aria-label="Collapse All"
                onClick={() => {
                  const next = new Set<string>();
                  expandedPathsRef.current = next;
                  setExpandedPaths(next);
                }}
              >
                <IconFoldDown size={15} />
              </button>
              <span className="explorer-toolbar-spacer" />
              <button
                className="explorer-toolbar-btn"
                title="Copy Selected"
                aria-label="Copy Selected"
                disabled={selectedTreeItems.length === 0}
                onClick={() =>
                  void executeCommand('explorer.copy', [
                    selectedTreeItems[0]?.path,
                    { selectedItems: selectedTreeItems },
                  ])
                }
              >
                <IconCopy size={15} />
              </button>
              <button
                className="explorer-toolbar-btn"
                title="Paste"
                aria-label="Paste"
                disabled={clipboard.length === 0}
                onClick={() => void executeCommand('explorer.paste', pasteTargetArgs())}
              >
                <IconClipboard size={15} />
              </button>
            </div>

            <div className="sidebar-content">
              {fileTree.length === 0 ? (
                <div className="empty-state">
                  <p>{rootPath ? 'This folder is empty' : 'No folder opened'}</p>
                  <button onClick={openFolder}>Open Folder</button>
                  {browserMode && (
                    <button onClick={showRemoteDialog}>Connect to Remote Server</button>
                  )}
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
                      const isDirectory = row.node.node_type === 'directory';
                      const isSelected =
                        selectedPaths.has(row.node.path) ||
                        (selectedPaths.size === 0 &&
                          row.node.node_type === 'file' &&
                          selectedFile === row.node.path);
                      const rowItems = selectedPaths.has(row.node.path)
                        ? selectedTreeItems.filter((item) =>
                            selectedPaths.has(item.path)
                          )
                        : [{ path: row.node.path, resourceType: row.node.node_type }];
                      const actionItems =
                        rowItems.length > 0
                          ? rowItems
                          : [{ path: row.node.path, resourceType: row.node.node_type }];
                      return (
                        <div
                          key={row.id}
                          className={`tree-row${isSelected ? ' selected' : ''}`}
                          style={{ paddingLeft: `${row.depth * treeIndent + 8}px` }}
                          role="treeitem"
                          aria-selected={isSelected}
                          aria-expanded={
                            isDirectory
                              ? expandedPaths.has(row.node.path)
                                ? 'true'
                                : 'false'
                              : undefined
                          }
                          onContextMenu={(e) => handleRowContextMenu(e, row)}
                        >
                          <button
                            className="tree-row-main"
                            data-row-index={rowIndex}
                            onClick={(e) => void handleRowClick(row, e)}
                            onFocus={() => handleRowFocus(rowIndex)}
                          >
                            {isDirectory ? (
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
                          <span className="tree-row-actions">
                            {isDirectory && (
                              <>
                                <button
                                  className="tree-action-btn"
                                  title="New File"
                                  aria-label="New File"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void executeCommand('explorer.newFile', [
                                      row.node.path,
                                      { resourceType: 'directory' },
                                    ]);
                                  }}
                                >
                                  <IconFilePlus size={13} />
                                </button>
                                <button
                                  className="tree-action-btn"
                                  title="New Folder"
                                  aria-label="New Folder"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void executeCommand('explorer.newFolder', [
                                      row.node.path,
                                      { resourceType: 'directory' },
                                    ]);
                                  }}
                                >
                                  <IconFolderPlus size={13} />
                                </button>
                              </>
                            )}
                            <button
                              className="tree-action-btn"
                              title="Rename"
                              aria-label="Rename"
                              onClick={(event) => {
                                event.stopPropagation();
                                void executeCommand('file.rename', [
                                  row.node.path,
                                  { resourceType: row.node.node_type },
                                ]);
                              }}
                            >
                              <IconPencil size={13} />
                            </button>
                            <button
                              className="tree-action-btn"
                              title="Copy"
                              aria-label="Copy"
                              onClick={(event) => {
                                event.stopPropagation();
                                void executeCommand('explorer.copy', [
                                  row.node.path,
                                  {
                                    resourceType: row.node.node_type,
                                    selectedItems: actionItems,
                                  },
                                ]);
                              }}
                            >
                              <IconCopy size={13} />
                            </button>
                            <button
                              className="tree-action-btn danger"
                              title="Delete"
                              aria-label="Delete"
                              onClick={(event) => {
                                event.stopPropagation();
                                void executeCommand('file.delete', [
                                  row.node.path,
                                  {
                                    resourceType: row.node.node_type,
                                    selectedItems: actionItems,
                                  },
                                ]);
                              }}
                            >
                              <IconTrash size={13} />
                            </button>
                          </span>
                        </div>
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
            explorerSelectedItems:
              selectedTreeItems.length > 0
                ? selectedTreeItems
                : contextMenuNode
                  ? [
                      {
                        path: contextMenuNode.path,
                        resourceType: contextMenuNode.node_type,
                      },
                    ]
                  : [],
            explorerSelectedCount: selectedPaths.size,
          },
        }}
        onClose={closeContextMenu}
      />
    </>
  );
}
