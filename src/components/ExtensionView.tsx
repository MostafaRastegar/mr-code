'use client';

import { useEffect, useRef, useState } from 'react';
import TreeItemView from './TreeItemView';
import { extensionCommands } from '../lib/contracts/commands';
import { WindowEventName } from '../lib/contracts/events';
import './ExtensionView.css';

export interface TreeItem {
  label?: string | { label: string };
  id?: string;
  description?: string;
  tooltip?: string;
  collapsibleState?: number;
  command?: { title: string; command: string; arguments?: any[] };
  contextValue?: string;
}

export interface TreeNode {
  element: any;
  item: TreeItem;
  children?: TreeNode[];
}

export interface ExtensionViewProps {
  viewId: string;
  title: string;
}

function normalizeNode(raw: any): TreeNode {
  const element = raw?.element ?? raw?.item ?? null;
  const item = (raw?.item ?? raw?.element ?? {}) as TreeItem;

  return {
    element,
    item,
    children: Array.isArray(raw?.children) ? raw.children.map(normalizeNode) : undefined,
  };
}

function getItemKey(node: TreeNode): string {
  const item = node.item;
  if (item.id) return item.id;
  if (typeof item.label === 'string') return item.label;
  if (item.label && typeof item.label === 'object' && item.label.label) {
    return item.label.label;
  }
  return 'tree-item';
}

function getRenderKey(node: TreeNode, index: number): string {
  return `${getItemKey(node)}::${index}`;
}

function elementsEqual(a: any, b: any): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function findPath(
  nodes: TreeNode[],
  key: string,
  targetElement: any,
  path: TreeNode[] = []
): TreeNode[] | null {
  for (const node of nodes) {
    const currentPath = [...path, node];
    if (getItemKey(node) === key || elementsEqual(node.element, targetElement)) {
      return currentPath;
    }

    if (node.children && node.children.length > 0) {
      const found = findPath(node.children, key, targetElement, currentPath);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export default function ExtensionView({ viewId, title }: ExtensionViewProps) {
  const [rootItems, setRootItemsState] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [_selectedIds, setSelectedIdsState] = useState<Set<string>>(new Set());

  const rootItemsRef = useRef<TreeNode[]>([]);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const treeContainerRef = useRef<HTMLDivElement | null>(null);
  const revealListenerRef = useRef<((event: Event) => void) | null>(null);

  function setRootItems(next: TreeNode[]) {
    rootItemsRef.current = next;
    setRootItemsState(next);
  }

  function setSelectedIds(next: Set<string>) {
    selectedIdsRef.current = next;
    setSelectedIdsState(next);
  }

  function refreshTree() {
    setRootItems([...rootItemsRef.current]);
  }

  async function notifyTreeEvent(event: string, details: Record<string, any> = {}) {
    try {
      await extensionCommands.treeNotifyEvent(viewId, event, details);
    } catch (err) {
      console.error(`[ExtensionView] Failed to notify tree event ${event}:`, err);
    }
  }

  async function loadTreeView() {
    try {
      setLoading(true);
      setError(null);

      const children = await extensionCommands.treeGetChildren<any>(viewId, null);

      setRootItems(Array.isArray(children) ? children.map(normalizeNode) : []);
      setSelectedIds(new Set());
      setLoading(false);
    } catch (err) {
      console.error(`Failed to load tree view ${viewId}:`, err);
      setError(String(err));
      setLoading(false);
    }
  }

  async function loadChildren(node: TreeNode): Promise<TreeNode[]> {
    try {
      const children = await extensionCommands.treeGetChildren<any>(viewId, node.element);
      return Array.isArray(children) ? children.map(normalizeNode) : [];
    } catch (err) {
      console.error('[ExtensionView] Failed to load children for node:', err);
      return [];
    }
  }

  function isItemSelected(node: TreeNode): boolean {
    return selectedIdsRef.current.has(getItemKey(node));
  }

  async function toggleExpanded(node: TreeNode) {
    if (node.item.collapsibleState === 1) {
      node.item.collapsibleState = 2;
      node.children = await loadChildren(node);
      await notifyTreeEvent('didExpand', { element: node.element });
    } else if (node.item.collapsibleState === 2) {
      node.item.collapsibleState = 1;
      node.children = [];
      await notifyTreeEvent('didCollapse', { element: node.element });
    }

    refreshTree();
  }

  async function handleItemClick(node: TreeNode) {
    const key = getItemKey(node);
    setSelectedIds(new Set([key]));
    await notifyTreeEvent('didChangeSelection', { selection: [node.element] });

    if (node.item.command) {
      try {
        await extensionCommands.executeCommand(
          node.item.command.command,
          node.item.command.arguments || []
        );
      } catch (err) {
        console.error('Failed to execute command:', err);
      }
    }

    if (node.item.collapsibleState === 1 || node.item.collapsibleState === 2) {
      await toggleExpanded(node);
    }

    refreshTree();
  }

  async function handleReveal(detail: any) {
    const element = detail?.element;
    if (!element) {
      return;
    }

    let treeItem: any = detail?.item;
    if (!treeItem) {
      try {
        treeItem = await extensionCommands.treeGetItem<any>(viewId, element);
      } catch (err) {
        console.warn('[ExtensionView] Failed to resolve tree item for reveal:', err);
      }
    }

    const targetNode = normalizeNode({ element, item: treeItem ?? element });
    const key = getItemKey(targetNode);
    const path = findPath(rootItemsRef.current, key, element);
    if (!path) {
      console.warn('[ExtensionView] Unable to reveal tree item (not found):', element);
      return;
    }

    const options = detail?.options || {};

    path.slice(0, -1).forEach((ancestor) => {
      if (ancestor.item.collapsibleState === 1) {
        ancestor.item.collapsibleState = 2;
      }
    });

    const target = path[path.length - 1];
    const expandTarget =
      options.expand === true || (typeof options.expand === 'number' && options.expand > 0);
    if (expandTarget && target.item.collapsibleState === 1) {
      target.item.collapsibleState = 2;
      if (!target.children || target.children.length === 0) {
        target.children = await loadChildren(target);
      }
    }

    if (options.select !== false) {
      const targetKey = getItemKey(target);
      setSelectedIds(new Set([targetKey]));
      await notifyTreeEvent('didChangeSelection', { selection: [target.element] });
    }

    refreshTree();

    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const treeContainer = treeContainerRef.current;
    if (treeContainer) {
      const keyValue = getItemKey(target);
      const escapedKey =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(keyValue)
          : keyValue.replace(/"/g, '\\"');
      const selector = `[data-tree-item="${escapedKey}"]`;
      const elementNode = treeContainer.querySelector(selector) as HTMLElement | null;
      elementNode?.scrollIntoView({ block: 'nearest' });
    }
  }

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      await loadTreeView();
      if (cancelled) return;
      await notifyTreeEvent('didChangeVisibility', { visible: true });

      const listener = (event: Event) => {
        const customEvent = event as CustomEvent<any>;
        const detail = customEvent.detail;
        if (!detail || detail.view_id !== viewId) {
          return;
        }
        void handleReveal(detail);
      };

      revealListenerRef.current = listener;
      window.addEventListener(WindowEventName.extensionTreeReveal, listener);
    };

    void init();

    return () => {
      cancelled = true;
      if (revealListenerRef.current) {
        window.removeEventListener(WindowEventName.extensionTreeReveal, revealListenerRef.current);
        revealListenerRef.current = null;
      }
      void notifyTreeEvent('didChangeVisibility', { visible: false });
    };
  }, [viewId]);

  return (
    <div className="extension-view">
      <div className="view-header">
        <h3>{title}</h3>
      </div>

      <div className="view-content">
        {loading ? (
          <div className="loading-state">
            <p>Loading...</p>
          </div>
        ) : error ? (
          <div className="error-state">
            <p>Failed to load view</p>
            <small>{error}</small>
          </div>
        ) : rootItems.length === 0 ? (
          <div className="empty-state">
            <p>No items</p>
          </div>
        ) : (
          <div className="tree-view" ref={treeContainerRef}>
            {rootItems.map((node, idx) => (
              <TreeItemView
                key={getRenderKey(node, idx)}
                node={node}
                depth={0}
                onItemClick={handleItemClick}
                isItemSelected={isItemSelected}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
