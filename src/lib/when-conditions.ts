export type WhenConditionType = 'boolean' | 'string';

export interface WhenConditionInfo {
  key: string;
  type: WhenConditionType;
  category: string;
  description: string;
  examples?: string[];
}

export const SYSTEM_WHEN_CONDITIONS: WhenConditionInfo[] = [
  {
    key: 'activeEditor',
    type: 'boolean',
    category: 'Editor',
    description: 'An editor is currently active',
  },
  {
    key: 'editorFocus',
    type: 'boolean',
    category: 'Editor',
    description: 'Focus is inside an editor group',
  },
  {
    key: 'editorTextFocus',
    type: 'boolean',
    category: 'Editor',
    description: 'The text editor has focus',
  },
  {
    key: 'editorHasSelection',
    type: 'boolean',
    category: 'Editor',
    description: 'The active editor has selected text',
  },
  {
    key: 'editorReadonly',
    type: 'boolean',
    category: 'Editor',
    description: 'The active editor is read-only',
  },
  {
    key: 'editorHasImplementationProvider',
    type: 'boolean',
    category: 'Editor',
    description: 'An implementation provider is available for the active editor',
  },
  {
    key: 'activeEditorLangId',
    type: 'string',
    category: 'Editor',
    description: 'Language id of the active editor',
    examples: ['markdown', 'typescript', 'javascript', 'html', 'json', 'python', 'rust'],
  },
  {
    key: 'editorLangId',
    type: 'string',
    category: 'Editor',
    description: 'Alias for activeEditorLangId',
    examples: ['markdown', 'typescript', 'javascript', 'html', 'json', 'python', 'rust'],
  },
  {
    key: 'resourceExtname',
    type: 'string',
    category: 'Resource',
    description: 'File extension of the active editor or selected explorer item',
    examples: ['.ts', '.tsx', '.js', '.md', '.json', '.rs', '.py', '.css', '.html'],
  },
  {
    key: 'resourceLangId',
    type: 'string',
    category: 'Resource',
    description: 'Language id of the active editor or selected explorer item',
    examples: ['markdown', 'typescript', 'javascript', 'html', 'json', 'python', 'rust'],
  },
  {
    key: 'explorerViewletVisible',
    type: 'boolean',
    category: 'Explorer',
    description: 'The Explorer sidebar is visible',
  },
  {
    key: 'explorerViewletFocus',
    type: 'boolean',
    category: 'Explorer',
    description: 'The Explorer sidebar has focus',
  },
  {
    key: 'filesExplorerFocus',
    type: 'boolean',
    category: 'Explorer',
    description: 'The file tree in the Explorer has focus',
  },
  {
    key: 'explorerResourceIsRoot',
    type: 'boolean',
    category: 'Explorer',
    description: 'The selected explorer item is the workspace root',
  },
  {
    key: 'explorerResourceReadonly',
    type: 'boolean',
    category: 'Explorer',
    description: 'The selected explorer item is read-only',
  },
  {
    key: 'searchViewletFocus',
    type: 'boolean',
    category: 'Search',
    description: 'The Search sidebar has focus',
  },
  {
    key: 'scmViewletFocus',
    type: 'boolean',
    category: 'Source Control',
    description: 'The Source Control sidebar has focus',
  },
  {
    key: 'sideBarFocus',
    type: 'boolean',
    category: 'Side Bar',
    description: 'Focus is inside the sidebar',
  },
  {
    key: 'inputFocus',
    type: 'boolean',
    category: 'Input',
    description: 'Focus is inside an input, textarea, select or editable element',
  },
  {
    key: 'svgeditorWebviewFocus',
    type: 'boolean',
    category: 'Editor',
    description: 'Focus is inside the SVG editor webview',
  },
];

export function filterWhenConditions(query: string): WhenConditionInfo[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 0);
  if (terms.length === 0) return SYSTEM_WHEN_CONDITIONS;
  return SYSTEM_WHEN_CONDITIONS.filter((condition) => {
    const haystack = [
      condition.key,
      condition.type,
      condition.category,
      condition.description,
      ...(condition.examples ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function buildConditionExpression(condition: WhenConditionInfo): string {
  if (condition.type === 'string') {
    const example = condition.examples?.[0] ?? 'value';
    return `${condition.key} == ${example}`;
  }
  return condition.key;
}

export function appendWhenCondition(
  expression: string,
  condition: WhenConditionInfo
): string {
  const token = buildConditionExpression(condition);
  const trimmed = expression.trim();
  if (!trimmed) return token;
  if (/(?:&&|\|\||\(|!)$/.test(trimmed)) {
    return `${trimmed} ${token}`;
  }
  return `${trimmed} && ${token}`;
}
