'use client';

import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import type { TreeNode } from './ExtensionView';
import './TreeItemView.css';

export interface TreeItemViewProps {
  node: TreeNode;
  depth: number;
  onItemClick: (node: TreeNode) => void;
  isItemSelected?: (node: TreeNode) => boolean;
}

function getLabel(target: TreeNode): string {
  const item = target.item;
  if (!item.label) return 'Unnamed';
  if (typeof item.label === 'string') return item.label;
  return item.label.label;
}

function getItemKey(target: TreeNode): string {
  const item = target.item;
  if (item.id) return item.id;
  return getLabel(target);
}

function getRenderKey(target: TreeNode, index: number): string {
  return `${getItemKey(target)}::${index}`;
}

export default function TreeItemView({
  node,
  depth,
  onItemClick,
  isItemSelected = () => false,
}: TreeItemViewProps) {
  return (
    <div className="tree-item-wrapper">
      <div
        className={`tree-item${isItemSelected(node) ? ' selected' : ''}`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        data-tree-item={getItemKey(node)}
        title={node.item.tooltip ?? getLabel(node)}
        onClick={(e) => {
          e.stopPropagation();
          onItemClick(node);
        }}
        role="treeitem"
        tabIndex={0}
        aria-selected={isItemSelected(node)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onItemClick(node);
        }}
      >
        <span className="icon">
          {node.item.collapsibleState === 1 ? (
            <IconChevronRight size={14} />
          ) : node.item.collapsibleState === 2 ? (
            <IconChevronDown size={14} />
          ) : null}
        </span>
        <span className="label">{getLabel(node)}</span>
        {node.item.description && (
          <span className="description">{node.item.description}</span>
        )}
      </div>

      {node.item.collapsibleState === 2 && node.children && (
        <>
          {node.children.map((child, idx) => (
            <TreeItemView
              key={getRenderKey(child, idx)}
              node={child}
              depth={depth + 1}
              onItemClick={onItemClick}
              isItemSelected={isItemSelected}
            />
          ))}
        </>
      )}
    </div>
  );
}
