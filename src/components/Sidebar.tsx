'use client';
import { invoke, open, isTauriRuntime } from '../lib/tauri';
import { showRemoteDialog } from '../stores/remoteDialog';
import { remoteStore } from '../lib/browser/remote';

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
  IconScissors,
  IconClipboard,
  IconRefresh,
  IconFoldDown,
  IconPlugConnected,
} from '@tabler/icons-react';
import {
  activeActivity,
  consumeExplorerFocus,
  explorerFocusRequest,
} from '../lib/activity-store';
import { WindowEventName } from '../lib/contracts/events';
import { executeCommand } from '../lib/command-dispatcher';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { getFileTone } from '../lib/file-tone';
import { settingsStore } from '../lib/settings-store';
import { isExcludedByRules } from '../lib/glob';
import { explorerClipboardStore } from '../lib/explorer-clipboard';
import { getMonacoInstance } from '../lib/monaco-instance';
import ContextMenu from './ContextMenu';
import './Sidebar.css';

const DebugView = lazy(() => import('./DebugView'));
const GitView = lazy(() => import('./GitView'));
const SearchView = lazy(() => import('./SearchView'));
const ExtensionView = lazy(() => import('./ExtensionView'));
const ExtensionWebviewView = lazy(() => import('./ExtensionWebview'));

import {
  EXTENSION_CONTRIBUTIONS_CHANGED_EVENT,
  loadExtensionViewLayout,
  type ExtensionViewContainerInstance,
  type ExtensionViewInstance,
} from '../lib/extension-contributions';
import { extensionCommands } from '../lib/contracts/commands';
import { recentProjectsMenu } from '../stores/recentProjectsMenu';
import { pushEscapeLayer } from '../lib/escape-stack';

type ExplorerTransferItem = { path: string; resourceType: 'file' | 'directory' };

const EXPLORER_DRAG_MIME = 'application/x-mrcode-explorer-items';

function parentPathOf(path: string): string {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return slash >= 0 ? path.slice(0, slash) : path;
}

function isPathInside(path: string, ancestor: string): boolean {
  return (
    path === ancestor ||
    path.startsWith(`${ancestor}/`) ||
    path.startsWith(`${ancestor}\\`)
  );
}

function isMacPlatform(): boolean {
  const platform =
    typeof navigator !== 'undefined'
      ? `${navigator.platform || ''} ${navigator.userAgent || ''}`
      : '';
  return /mac/i.test(platform);
}

function isCopyDragModifier(event: React.DragEvent): boolean {
  if (isMacPlatform()) {
    return event.metaKey || event.altKey;
  }
  return event.ctrlKey;
}

function isTrackedCopyModifier(state: { ctrl: boolean; meta: boolean; alt: boolean }): boolean {
  if (isMacPlatform()) {
    return state.meta || state.alt;
  }
  return state.ctrl;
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
  const explorerFocusRequested = useStoreValue(explorerFocusRequest);
  const activeEditorPath = useStoreSelector(editorStore, (state) => {
    const tab = state.tabs.find((item) => item.id === state.activeTabId);
    return tab?.path ?? null;
  });
  const activeFilePath = activeEditorPath ?? selectedFile;
  const recentProjects = useStoreValue(recentProjectsStore);
  const remote = useStoreValue(remoteStore);
  const filesExclude = useStoreSelector(settingsStore, (s) => s.files.exclude);
  const treeIndent = useStoreSelector(settingsStore, (s) => s.workbench.treeIndent);

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const recentMenuVisible = useStoreValue(recentProjectsMenu);
  const setRecentMenuVisible = (value: boolean | ((visible: boolean) => boolean)) => {
    const current = get(recentProjectsMenu);
    recentProjectsMenu.set(typeof value === 'function' ? value(current) : value);
  };
  const recentMenuRef = useRef<HTMLDivElement | null>(null);
  const expandedPathsRef = useRef(expandedPaths);
  expandedPathsRef.current = expandedPaths;

  const [extensionContainers, setExtensionContainers] = useState<
    ExtensionViewContainerInstance[]
  >([]);
  const [extensionViews, setExtensionViews] = useState<ExtensionViewInstance[]>([]);
  const activeExtensionContainer = useMemo(
    () => extensionContainers.find((container) => container.key === currentActivity),
    [extensionContainers, currentActivity]
  );
  const activeContainerKey = activeExtensionContainer?.key;
  const activeContainerViewKey = activeExtensionContainer?.views.map((view) => view.id).join('|');

  useEffect(() => {
    if (!activeExtensionContainer) return;
    for (const view of activeExtensionContainer.views) {
      void extensionCommands.triggerActivation('onView', view.id).catch(() => {});
    }
  }, [activeContainerKey, activeContainerViewKey]);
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
  const focusedRowPathRef = useRef<string | null>(null);
  const clipboard = useStoreValue(explorerClipboardStore);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const selectedPathsRef = useRef(selectedPaths);
  selectedPathsRef.current = selectedPaths;
  const selectionAnchorRef = useRef(selectionAnchor);
  selectionAnchorRef.current = selectionAnchor;
  const [dropTargetDirectory, setDropTargetDirectory] = useState<string | null>(null);
  const [draggingPaths, setDraggingPaths] = useState<Set<string>>(() => new Set());
  const dragPayloadRef = useRef<ExplorerTransferItem[] | null>(null);
  const dragCopyModifierRef = useRef({ armed: true, copy: false });
  const modifierKeysRef = useRef({ ctrl: false, meta: false, alt: false });

  const virtualListOptions: VirtualListOptions = { itemHeight: 24, overscan: 8 };

  async function loadExtensionViews() {
    try {
      const layout = await loadExtensionViewLayout();
      setExtensionContainers(layout.containers);
      setExtensionViews(layout.views);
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
    const syncModifiers = (event: KeyboardEvent | MouseEvent) => {
      modifierKeysRef.current = {
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
      };
    };
    const handleKeyDown = (event: KeyboardEvent) => syncModifiers(event);
    const handleMouseDown = (event: MouseEvent) => syncModifiers(event);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyDown, true);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('pointerdown', handleMouseDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyDown, true);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('pointerdown', handleMouseDown, true);
    };
  }, []);

  useEffect(() => {
    if (currentActivity !== 'explorer') return;
    const handleUndoRedo = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const isUndo = key === 'z' && !event.shiftKey;
      const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!isUndo && !isRedo) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        if (
          target.closest('.monaco-editor') ||
          target.closest('[data-command-focus="editor"]')
        ) {
          return;
        }
        const tagName = target.tagName.toLowerCase();
        if (
          tagName === 'input' ||
          tagName === 'textarea' ||
          tagName === 'select' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      void executeCommand(isUndo ? 'explorer.undo' : 'explorer.redo');
    };
    window.addEventListener('keydown', handleUndoRedo);
    return () => window.removeEventListener('keydown', handleUndoRedo);
  }, [currentActivity]);

  useEffect(() => {
    if (!explorerFocusRequested || currentActivity !== 'explorer') return;
    const timer = window.setTimeout(() => {
      if (focusExplorerTree()) {
        consumeExplorerFocus();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [explorerFocusRequested, currentActivity, flatRows, activeFilePath]);

  useEffect(() => {
    const handleRefreshWorkspace = () => {
      void refreshWorkspace();
    };
    const handleCollapseAll = () => {
      const next = new Set<string>();
      expandedPathsRef.current = next;
      setExpandedPaths(next);
    };

    const handleExtensionContributionsChanged = () => {
      void loadExtensionViews();
    };
    window.addEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
    window.addEventListener(WindowEventName.collapseAllExplorer, handleCollapseAll);
    window.addEventListener(
      EXTENSION_CONTRIBUTIONS_CHANGED_EVENT,
      handleExtensionContributionsChanged
    );
    void loadExtensionViews();

    return () => {
      window.removeEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
      window.removeEventListener(WindowEventName.collapseAllExplorer, handleCollapseAll);
      window.removeEventListener(
        EXTENSION_CONTRIBUTIONS_CHANGED_EVENT,
        handleExtensionContributionsChanged
      );
    };
  }, []);

  useEffect(() => {
    if (!activeFilePath) return;
    const previous = selectedPathsRef.current;
    if (!previous.has(activeFilePath)) {
      const next = new Set([activeFilePath]);
      selectedPathsRef.current = next;
      setSelectedPaths(next);
    }
    setSelectionAnchor((previousAnchor) => previousAnchor ?? activeFilePath);
    if (!selectionAnchorRef.current) {
      selectionAnchorRef.current = activeFilePath;
    }
  }, [activeFilePath]);

  useEffect(() => {
    if (!recentMenuVisible) return;
    return pushEscapeLayer(() => setRecentMenuVisible(false));
  }, [recentMenuVisible]);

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

  function restoreExplorerFocus(preferredPath: string | null) {
    const container = treeContainerRef.current;
    if (!container) return;
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.tree-row-main')
    );
    const target = preferredPath
      ? buttons.find((button) => button.dataset.path === preferredPath)
      : undefined;
    if (target) {
      const index = Number(target.dataset.rowIndex);
      if (Number.isFinite(index)) focusedRowIndexRef.current = index;
      focusedRowPathRef.current = preferredPath;
      target.focus();
      return;
    }
    const fallback =
      buttons.find((button) => selectedPathsRef.current.has(button.dataset.path ?? '')) ??
      buttons[0];
    if (fallback) {
      const index = Number(fallback.dataset.rowIndex);
      if (Number.isFinite(index)) focusedRowIndexRef.current = index;
      focusedRowPathRef.current = fallback.dataset.path ?? null;
      fallback.focus();
      return;
    }
    container.focus();
  }

  async function refreshWorkspace() {
    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath) return;
    const activeElement =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const container = treeContainerRef.current;
    const sidebar = container?.closest('.sidebar') ?? null;
    const explorerActive = get(activeActivity) === 'explorer';
    const shouldRestoreFocus =
      explorerActive &&
      (!activeElement ||
        activeElement === document.body ||
        (!!container && container.contains(activeElement)) ||
        (!!sidebar && sidebar.contains(activeElement)));
    const editorState = get(editorStore);
    const activeTab = editorState.tabs.find((tab) => tab.id === editorState.activeTabId);
    const preferredFocusPath =
      focusedRowPathRef.current ??
      Array.from(selectedPathsRef.current)[0] ??
      activeTab?.path ??
      null;
    const expanded = Array.from(expandedPathsRef.current).sort((a, b) => a.length - b.length);
    await workspaceStore.loadRootTree(rootPath);
    for (const path of expanded) {
      await workspaceStore.expandDirectory(path);
    }
    if (shouldRestoreFocus) {
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      });
      restoreExplorerFocus(preferredFocusPath);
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
    event: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {},
    focusEditorAfterOpen: boolean = false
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
        selectedPathsRef.current = next;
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
      selectedPathsRef.current = next;
      setSelectedPaths(next);
      setSelectionAnchor(path);
      selectionAnchorRef.current = path;
      return;
    }
    const next = new Set([path]);
    selectedPathsRef.current = next;
    setSelectedPaths(next);
    setSelectionAnchor(path);
    selectionAnchorRef.current = path;
    if (row.node.node_type === 'directory') {
      await toggleDirectory(row.node);
    } else {
      workspaceStore.selectFile(path);
      await openFile(path);
      if (focusEditorAfterOpen) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            getMonacoInstance()?.focus();
          });
        });
      }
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

  function getDropTargetDirectory(node: FileNode): string | null {
    if (node.node_type === 'directory') return node.path;
    const parent = parentPathOf(node.path);
    return parent || get(workspaceStore).rootPath;
  }

  function canDropItems(
    items: ExplorerTransferItem[],
    targetDirectory: string,
    copy: boolean
  ): boolean {
    return items.some((item) => {
      if (
        item.resourceType === 'directory' &&
        isPathInside(targetDirectory, item.path)
      ) {
        return false;
      }
      if (!copy && parentPathOf(item.path) === targetDirectory) {
        return false;
      }
      return true;
    });
  }

  function resolveDragCopy(event: React.DragEvent): boolean {
    const state = dragCopyModifierRef.current;
    const held =
      isCopyDragModifier(event) || isTrackedCopyModifier(modifierKeysRef.current);
    if (!held) state.armed = true;
    state.copy = held && state.armed;
    return state.copy;
  }

  function readDragPayload(event: React.DragEvent): ExplorerTransferItem[] {
    const payload = dragPayloadRef.current;
    if (payload && payload.length > 0) return payload;
    try {
      const raw = event.dataTransfer.getData(EXPLORER_DRAG_MIME);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (entry): entry is Record<string, unknown> =>
            !!entry && typeof entry === 'object' && typeof entry.path === 'string'
        )
        .map((entry) => ({
          path: entry.path as string,
          resourceType: entry.resourceType === 'directory' ? 'directory' : 'file',
        }));
    } catch {
      return [];
    }
  }

  function handleRowDragStart(event: React.DragEvent<HTMLDivElement>, row: VirtualTreeRow) {
    const path = row.node.path;
    let items: ExplorerTransferItem[];
    if (selectedPathsRef.current.has(path)) {
      items = selectedItemsFor(path, row.node.node_type);
    } else {
      const next = new Set([path]);
      setSelectedPaths(next);
      selectedPathsRef.current = next;
      setSelectionAnchor(path);
      selectionAnchorRef.current = path;
      items = [{ path, resourceType: row.node.node_type }];
    }
    if (items.length === 0) {
      items = [{ path, resourceType: row.node.node_type }];
    }
    const modifierHeldAtStart =
      isCopyDragModifier(event) || isTrackedCopyModifier(modifierKeysRef.current);
    dragCopyModifierRef.current = {
      armed: !(items.length > 1 && modifierHeldAtStart),
      copy: false,
    };
    dragPayloadRef.current = items;
    setDraggingPaths(new Set(items.map((item) => item.path)));
    event.dataTransfer.effectAllowed = 'copyMove';
    try {
      event.dataTransfer.setData(EXPLORER_DRAG_MIME, JSON.stringify(items));
      event.dataTransfer.setData('text/plain', items.map((item) => item.path).join('\n'));
    } catch {
    }
  }

  function handleRowDragEnd() {
    dragPayloadRef.current = null;
    dragCopyModifierRef.current = { armed: true, copy: false };
    setDraggingPaths(new Set());
    setDropTargetDirectory(null);
  }

  function handleRowDragOver(event: React.DragEvent<HTMLDivElement>, row: VirtualTreeRow) {
    const items = dragPayloadRef.current;
    if (!items || items.length === 0) return;
    event.stopPropagation();
    const targetDirectory = getDropTargetDirectory(row.node);
    if (!targetDirectory) return;
    const copy = resolveDragCopy(event);
    if (!canDropItems(items, targetDirectory, copy)) {
      setDropTargetDirectory(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = copy ? 'copy' : 'move';
    setDropTargetDirectory((current) =>
      current === targetDirectory ? current : targetDirectory
    );
  }

  function handleRowDrop(event: React.DragEvent<HTMLDivElement>, row: VirtualTreeRow) {
    const items = readDragPayload(event);
    dragPayloadRef.current = null;
    setDraggingPaths(new Set());
    setDropTargetDirectory(null);
    if (items.length === 0) return;
    event.stopPropagation();
    const targetDirectory = getDropTargetDirectory(row.node);
    if (!targetDirectory) return;
    const copy = resolveDragCopy(event);
    if (!canDropItems(items, targetDirectory, copy)) return;
    event.preventDefault();
    const targetButton = event.currentTarget.querySelector<HTMLButtonElement>('.tree-row-main');
    if (targetButton) {
      const index = Number(targetButton.dataset.rowIndex);
      if (Number.isFinite(index)) focusedRowIndexRef.current = index;
      focusedRowPathRef.current = row.node.path;
      targetButton.focus();
    }
    void executeCommand('explorer.transfer', [items, targetDirectory, copy]);
  }

  function handleTreeDragOver(event: React.DragEvent<HTMLDivElement>) {
    const items = dragPayloadRef.current;
    if (!items || items.length === 0) return;
    const root = get(workspaceStore).rootPath;
    if (!root) return;
    const copy = resolveDragCopy(event);
    if (!canDropItems(items, root, copy)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = copy ? 'copy' : 'move';
    setDropTargetDirectory((current) => (current === root ? current : root));
  }

  function handleTreeDragLeave(event: React.DragEvent<HTMLDivElement>) {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setDropTargetDirectory(null);
  }

  function handleTreeDrop(event: React.DragEvent<HTMLDivElement>) {
    const items = dragPayloadRef.current;
    dragPayloadRef.current = null;
    setDraggingPaths(new Set());
    setDropTargetDirectory(null);
    if (!items || items.length === 0) return;
    const root = get(workspaceStore).rootPath;
    if (!root) return;
    const copy = resolveDragCopy(event);
    if (!canDropItems(items, root, copy)) return;
    event.preventDefault();
    dragCopyModifierRef.current = { armed: true, copy: false };
    treeContainerRef.current?.focus();
    void executeCommand('explorer.transfer', [items, root, copy]);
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

  function handleSidebarContextMenu(e: React.MouseEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedPaths(new Set());
    selectedPathsRef.current = new Set();
    setSelectionAnchor(null);
    selectionAnchorRef.current = null;
    setContextMenuX(e.clientX);
    setContextMenuY(e.clientY);
    setContextMenuNode(null);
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

  function focusRowAt(index: number): boolean {
    const container = treeContainerRef.current;
    if (!container) return false;
    const selector = `.tree-row-main[data-row-index="${index}"]`;
    const target = container.querySelector<HTMLButtonElement>(selector);
    if (target) {
      target.focus();
      return true;
    }
    const scroller = container.querySelector<HTMLElement>('.virtual-list-container');
    if (!scroller) return false;
    const itemHeight = virtualListOptions.itemHeight;
    const top = index * itemHeight;
    const bottom = top + itemHeight;
    const viewport = scroller.clientHeight || 240;
    if (top < scroller.scrollTop) {
      scroller.scrollTop = top;
    } else if (bottom > scroller.scrollTop + viewport) {
      scroller.scrollTop = bottom - viewport;
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        container.querySelector<HTMLButtonElement>(selector)?.focus();
      });
    });
    return true;
  }

  function focusExplorerTree(): boolean {
    if (currentActivity !== 'explorer') return false;
    const container = treeContainerRef.current;
    if (!container) return false;
    let index = focusedRowIndexRef.current;
    if (index < 0 || index >= flatRows.length) {
      const activeIndex = flatRows.findIndex((row) => row.id === activeFilePath);
      const selectedIndex = flatRows.findIndex((row) => selectedPathsRef.current.has(row.id));
      index = activeIndex >= 0 ? activeIndex : selectedIndex >= 0 ? selectedIndex : 0;
    }
    focusedRowIndexRef.current = index;
    focusedRowPathRef.current = flatRows[index]?.id ?? focusedRowPathRef.current;
    if (!focusRowAt(index)) {
      container.focus();
    }
    return true;
  }

  function focusTreeRow(rows: HTMLButtonElement[], index: number, extend: boolean) {
    const clamped = Math.max(0, Math.min(index, flatRows.length - 1));
    focusedRowIndexRef.current = clamped;
    if (!focusRowAt(clamped)) {
      rows[clamped]?.focus();
    }
    const row = flatRows[clamped];
    if (!row) return;
    focusedRowPathRef.current = row.id;
    if (extend && selectionAnchorRef.current) {
      const anchorIndex = flatRows.findIndex((entry) => entry.id === selectionAnchorRef.current);
      if (anchorIndex >= 0) {
        const start = Math.min(anchorIndex, clamped);
        const end = Math.max(anchorIndex, clamped);
        const next = new Set(selectedPathsRef.current);
        for (let position = start; position <= end; position += 1) {
          next.add(flatRows[position].id);
        }
        selectedPathsRef.current = next;
        setSelectedPaths(next);
        return;
      }
    }
    const next = new Set([row.id]);
    selectedPathsRef.current = next;
    setSelectedPaths(next);
    setSelectionAnchor(row.id);
    selectionAnchorRef.current = row.id;
  }

  function handleTreeKeydown(e: React.KeyboardEvent<HTMLDivElement>) {
    const rows = getTreeRowElements();
    if (rows.length === 0) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 'a') {
      e.preventDefault();
      const next = new Set(flatRows.map((row) => row.id));
      selectedPathsRef.current = next;
      setSelectedPaths(next);
      setSelectionAnchor(flatRows[0]?.id ?? null);
      selectionAnchorRef.current = flatRows[0]?.id ?? null;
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
    if (mod && key === 'x') {
      const items = selectedItemsFor();
      if (items.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        void executeCommand('explorer.cut', [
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
        void handleRowClick(activeRow, {}, true).catch((error) =>
          console.error('[Explorer] Failed to open row:', error)
        );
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
    focusedRowPathRef.current = flatRows[index]?.id ?? focusedRowPathRef.current;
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
                <button
                  className={`open-folder-btn${remote.connected ? (remote.remoteWorkspaceRoot ? ' remote-active' : ' remote-connected') : ''}`}
                  onClick={showRemoteDialog}
                  title={remote.connected ? `Remote: ${remote.url}${remote.remoteWorkspaceRoot ? ` (${remote.remoteWorkspaceRoot})` : ''}` : 'Remote / SSH'}
                  aria-label="Remote / SSH"
                >
                  <IconPlugConnected size={18} />
                </button>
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
                title="Cut Selected"
                aria-label="Cut Selected"
                disabled={selectedTreeItems.length === 0}
                onClick={() =>
                  void executeCommand('explorer.cut', [
                    selectedTreeItems[0]?.path,
                    { selectedItems: selectedTreeItems },
                  ])
                }
              >
                <IconScissors size={15} />
              </button>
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

            <div className="sidebar-content" onContextMenu={handleSidebarContextMenu}>
              {fileTree.length === 0 ? (
                <div className="empty-state">
                  <p>{rootPath ? 'This folder is empty' : 'No folder opened'}</p>
                  <button onClick={openFolder}>Open Folder</button>
                  <button onClick={showRemoteDialog}>{remote.connected ? (remote.remoteWorkspaceRoot ? 'Remote Connected' : 'Open Remote Folder') : 'Connect Remote / SSH'}</button>
                  {renderRecentProjects('recent-projects recent-projects-empty-state')}
                </div>
              ) : (
                <div
                  ref={treeContainerRef}
                  className={`explorer-tree${
                    dropTargetDirectory && dropTargetDirectory === rootPath
                      ? ' drop-target-root'
                      : ''
                  }`}
                  role="tree"
                  aria-label="File explorer"
                  tabIndex={0}
                  onKeyDown={handleTreeKeydown}
                  onDragOver={handleTreeDragOver}
                  onDragLeave={handleTreeDragLeave}
                  onDrop={handleTreeDrop}
                >
                  <VirtualList items={flatRows} options={virtualListOptions}>
                    {(row: VirtualTreeRow, rowIndex: number) => {
                      const Icon = getIconComponent(row.node, expandedPaths);
                      const isDirectory = row.node.node_type === 'directory';
                      const tone = isDirectory ? 'folder' : getFileTone(row.node.name);
                      const isSelected = selectedPaths.has(row.node.path);
                      const isActive =
                        !isDirectory && activeFilePath === row.node.path;
                      const isDropTarget =
                        isDirectory && dropTargetDirectory === row.node.path;
                      const isDragging = draggingPaths.has(row.node.path);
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
                          className={`tree-row${isDirectory ? ' directory' : ''}${
                            isSelected ? ' selected' : ''
                          }${isActive ? ' active' : ''}${
                            isDropTarget ? ' drop-target' : ''
                          }${isDragging ? ' dragging' : ''}`}
                          style={{ paddingLeft: `${row.depth * treeIndent + 8}px` }}
                          role="treeitem"
                          aria-selected={isSelected || isActive}
                          aria-expanded={
                            isDirectory
                              ? expandedPaths.has(row.node.path)
                                ? 'true'
                                : 'false'
                              : undefined
                          }
                          draggable
                          onDragStart={(e) => handleRowDragStart(e, row)}
                          onDragEnd={handleRowDragEnd}
                          onDragOver={(e) => handleRowDragOver(e, row)}
                          onDrop={(e) => handleRowDrop(e, row)}
                          onContextMenu={(e) => handleRowContextMenu(e, row)}
                        >
                          {Array.from({ length: row.depth }).map((_, guideIndex) => (
                            <span
                              key={guideIndex}
                              className="tree-guide"
                              aria-hidden="true"
                              style={{ left: `${guideIndex * treeIndent + 12}px` }}
                            />
                          ))}
                          <button
                            className="tree-row-main"
                            data-row-index={rowIndex}
                            data-path={row.node.path}
                            onClick={(e) =>
                              void handleRowClick(row, e).catch((error) =>
                                console.error('[Explorer] Failed to open row:', error)
                              )
                            }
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
                            <span className={`tree-icon tone-${tone}`}>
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
              {currentActivity === 'debug' ? (
                <DebugView />
              ) : currentActivity === 'scm' ? (
                <GitView />
              ) : currentActivity === 'search' ? (
                <SearchView />
              ) : activeExtensionContainer ? (
                <div className="extension-container-views">
                  {activeExtensionContainer.views.map((view) =>
                    view.type === 'webview' ? (
                      <ExtensionWebviewView key={view.id} viewId={view.id} title={view.title} />
                    ) : (
                      <ExtensionView key={view.id} viewId={view.id} title={view.title} />
                    )
                  )}
                </div>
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
          resource_path: contextMenuNode?.path ?? rootPath ?? '',
          resource_extension: contextMenuNode?.name.includes('.')
            ? contextMenuNode.name.split('.').pop()
            : undefined,
          custom: {
            explorerResourceIsDirectory: contextMenuNode
              ? contextMenuNode.node_type === 'directory'
              : Boolean(rootPath),
            explorerResourceIsFile: contextMenuNode?.node_type === 'file',
            explorerBackgroundContext: !contextMenuNode,
            explorerSelectedItems: contextMenuNode
              ? selectedTreeItems.length > 0
                ? selectedTreeItems
                : [
                    {
                      path: contextMenuNode.path,
                      resourceType: contextMenuNode.node_type,
                    },
                  ]
              : [],
            explorerSelectedCount: contextMenuNode ? selectedPaths.size : 0,
          },
        }}
        onClose={closeContextMenu}
      />
    </>
  );
}
