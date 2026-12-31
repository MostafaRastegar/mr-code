export interface GitTreeChange {
  path: string;
  status: string;
  staged: boolean;
}

export interface GitTreeFolder<T extends GitTreeChange = GitTreeChange> {
  type: 'folder';
  name: string;
  path: string;
  children: GitTreeNode<T>[];
}

export interface GitTreeFile<T extends GitTreeChange = GitTreeChange> {
  type: 'file';
  name: string;
  path: string;
  change: T;
}

export type GitTreeNode<T extends GitTreeChange = GitTreeChange> =
  | GitTreeFolder<T>
  | GitTreeFile<T>;

function sortNodes<T extends GitTreeChange>(nodes: GitTreeNode<T>[]): void {
  nodes.sort((left, right) => {
    if (left.type !== right.type) return left.type === 'folder' ? -1 : 1;
    return left.name.localeCompare(right.name);
  });
  for (const node of nodes) {
    if (node.type === 'folder') sortNodes(node.children);
  }
}

export function buildGitChangesTree<T extends GitTreeChange>(changes: T[]): GitTreeNode<T>[] {
  const root: GitTreeNode<T>[] = [];
  const folderNodes = new Map<string, GitTreeFolder<T>>();

  const ensureFolder = (folderPath: string, name: string): GitTreeFolder<T> => {
    const existing = folderNodes.get(folderPath);
    if (existing) return existing;
    const folder: GitTreeFolder<T> = {
      type: 'folder',
      name,
      path: folderPath,
      children: [],
    };
    folderNodes.set(folderPath, folder);
    return folder;
  };

  for (const change of changes) {
    const normalized = change.path.replace(/\\/g, '/');
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length === 0) continue;
    const fileName = parts[parts.length - 1];
    let parentChildren = root;
    let currentPath = '';
    for (let index = 0; index < parts.length - 1; index += 1) {
      const part = parts[index];
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      let folder = folderNodes.get(currentPath);
      if (!folder) {
        folder = ensureFolder(currentPath, part);
        parentChildren.push(folder);
      }
      parentChildren = folder.children;
    }
    parentChildren.push({
      type: 'file',
      name: fileName,
      path: change.path,
      change,
    });
  }

  sortNodes(root);
  return root;
}

export function countTreeFiles<T extends GitTreeChange>(nodes: GitTreeNode<T>[]): number {
  let count = 0;
  for (const node of nodes) {
    count += node.type === 'folder' ? countTreeFiles(node.children) : 1;
  }
  return count;
}
