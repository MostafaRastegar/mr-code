'use client';

import { useState } from 'react';
import { isNodeExpanded as checkNodeExpanded, type FileNode } from '../stores/workspace';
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
} from '@tabler/icons-react';
import ContextMenu from './ContextMenu';
import './TreeNode.css';

export interface TreeNodeProps {
  node: FileNode;
  selectedFile: string | null;
  onFileClick: (node: FileNode) => void;
  depth: number;
}

export default function TreeNode({
  node,
  selectedFile,
  onFileClick,
  depth,
}: TreeNodeProps) {
  const isSelected = selectedFile === node.path;
  const isExpanded = checkNodeExpanded(node);
  const hasChildren = node.children && node.children.length > 0;

  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [contextMenuX, setContextMenuX] = useState(0);
  const [contextMenuY, setContextMenuY] = useState(0);
  const [contextMenuContext, setContextMenuContext] = useState<{
    explorer_focused: boolean;
    resource_path: string;
    resource_extension?: string;
    custom: {
      explorerResourceIsDirectory: boolean;
      explorerResourceIsFile: boolean;
    };
  }>({
    explorer_focused: true,
    resource_path: '',
    custom: {
      explorerResourceIsDirectory: false,
      explorerResourceIsFile: false,
    },
  });

  function handleContextMenu(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenuX(e.clientX);
    setContextMenuY(e.clientY);
    setContextMenuContext({
      explorer_focused: true,
      resource_path: node.path,
      resource_extension:
        node.node_type === 'file' && node.name.includes('.')
          ? node.name.split('.').pop()
          : undefined,
      custom: {
        explorerResourceIsDirectory: node.node_type === 'directory',
        explorerResourceIsFile: node.node_type === 'file',
      },
    });
    setContextMenuVisible(true);
  }

  function closeContextMenu() {
    setContextMenuVisible(false);
  }

  function getIconComponent(fileNode: FileNode) {
    if (fileNode.node_type === 'directory') {
      return isExpanded ? IconFolderOpen : IconFolder;
    }

    const ext = '.' + fileNode.name.split('.').pop();
    const iconMap: Record<string, typeof IconFile> = {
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

  const IconComponent = getIconComponent(node);

  return (
    <div className="tree-node" style={{ paddingLeft: `${depth * 12}px` }}>
      <button
        className={`node-item${isSelected ? ' selected' : ''}${
          node.node_type === 'directory' ? ' directory' : ''
        }`}
        role="treeitem"
        aria-selected={isSelected}
        onClick={() => onFileClick(node)}
        onContextMenu={handleContextMenu}
      >
        <span className="node-icon">
          <IconComponent size={16} />
        </span>
        <span className="node-name">{node.name}</span>
      </button>

      {node.node_type === 'directory' && isExpanded && hasChildren && (
        <div className="node-children">
          {(node.children || []).map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              selectedFile={selectedFile}
              onFileClick={onFileClick}
              depth={depth + 1}
            />
          ))}
        </div>
      )}

      <ContextMenu
        visible={contextMenuVisible}
        x={contextMenuX}
        y={contextMenuY}
        location="explorer/context"
        context={contextMenuContext}
        onClose={closeContextMenu}
      />
    </div>
  );
}
