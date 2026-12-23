export interface BuiltinCommandInfo {
  id: string;
  label: string;
  category: string | null;
  owner: string;
  keybinding: string | null;
  when: string | null;
}

export interface BuiltinKeybinding {
  command: string;
  key: string;
  when?: string;
  platform?: string;
  owner: string;
  args?: unknown;
}

export interface BuiltinMenuItem {
  command: string;
  location?: string;
  when?: string;
  group?: string;
  title?: string;
  icon?: string;
  owner: string;
  alt?: string;
}

export const BUILTIN_COMMANDS: BuiltinCommandInfo[] = [
  {
    "id": "file.save",
    "label": "File: Save",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": "Ctrl+S",
    "when": "activeEditor"
  },
  {
    "id": "file.saveAll",
    "label": "File: Save All",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": "Ctrl+K S",
    "when": "activeEditor"
  },
  {
    "id": "file.close",
    "label": "File: Close Editor",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": "Ctrl+W",
    "when": "activeEditor"
  },
  {
    "id": "file.closeAll",
    "label": "File: Close All Editors",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": "Ctrl+K W",
    "when": "activeEditor"
  },
  {
    "id": "view.toggleSidebar",
    "label": "View: Toggle Sidebar",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+B",
    "when": null
  },
  {
    "id": "view.togglePanel",
    "label": "View: Toggle Panel",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+J",
    "when": null
  },
  {
    "id": "editor.action.formatDocument",
    "label": "Format Document",
    "category": "Editor",
    "owner": "__builtin__",
    "keybinding": "Shift+Alt+F",
    "when": "editorTextFocus"
  },
  {
    "id": "actions.find",
    "label": "Edit: Find",
    "category": "Edit",
    "owner": "__builtin__",
    "keybinding": "Ctrl+F",
    "when": "editorTextFocus"
  },
  {
    "id": "editor.action.startFindReplaceAction",
    "label": "Edit: Replace",
    "category": "Edit",
    "owner": "__builtin__",
    "keybinding": "Ctrl+H",
    "when": "editorTextFocus"
  },
  {
    "id": "workbench.action.showCommands",
    "label": "Show All Commands",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+P",
    "when": null
  },
  {
    "id": "workbench.action.quickOpen",
    "label": "Go to File...",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+P",
    "when": null
  },
  {
    "id": "workbench.action.showAllSymbols",
    "label": "Go to Symbol in Workspace...",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+T",
    "when": null
  },
  {
    "id": "workbench.view.explorer",
    "label": "View: Show Explorer",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+E",
    "when": null
  },
  {
    "id": "workbench.action.findInFiles",
    "label": "Search: Find in Files",
    "category": "Search",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+F",
    "when": null
  },
  {
    "id": "workbench.view.scm",
    "label": "View: Show Source Control",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+G",
    "when": null
  },
  {
    "id": "workbench.view.extensions",
    "label": "View: Show Extensions",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+X",
    "when": null
  },
  {
    "id": "mrcode.agent.open",
    "label": "Agent: Open Agent",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.newSession",
    "label": "Agent: New Session",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.toggleMode",
    "label": "Agent: Toggle Build/Plan Mode",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.start",
    "label": "Agent: Start Server",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.stop",
    "label": "Agent: Stop Server",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.abort",
    "label": "Agent: Stop Current Run",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.refresh",
    "label": "Agent: Refresh Sessions",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "workbench.action.openSettings",
    "label": "Preferences: Open Settings",
    "category": "Preferences",
    "owner": "__builtin__",
    "keybinding": "Ctrl+,",
    "when": null
  },
  {
    "id": "mrcode.toggleResourceMetrics",
    "label": "Developer: Toggle Resource Metrics",
    "category": "Developer",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+M",
    "when": null
  },
  {
    "id": "workbench.action.reloadWindow",
    "label": "Developer: Reload Window",
    "category": "Developer",
    "owner": "__builtin__",
    "keybinding": "Ctrl+R",
    "when": null
  },
  {
    "id": "workbench.action.navigateBack",
    "label": "Go: Navigate Back",
    "category": "Go",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Alt+Left",
    "when": null
  },
  {
    "id": "workbench.action.navigateForward",
    "label": "Go: Navigate Forward",
    "category": "Go",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Alt+Right",
    "when": null
  },
  {
    "id": "workbench.action.files.newUntitledFile",
    "label": "File: New Text File",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": "Ctrl+N",
    "when": null
  },
  {
    "id": "workbench.action.newWindow",
    "label": "Window: New Window",
    "category": "Window",
    "owner": "__builtin__",
    "keybinding": "Ctrl+Shift+N",
    "when": null
  },
  {
    "id": "workbench.action.splitEditorRight",
    "label": "View: Split Editor Right",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "workbench.action.splitEditorDown",
    "label": "View: Split Editor Down",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.layout.single",
    "label": "Layout: Single Column",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.layout.two",
    "label": "Layout: Two Columns",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.layout.three",
    "label": "Layout: Three Columns",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.layout.reset",
    "label": "Layout: Reset Layout",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.togglePane",
    "label": "Agent: Toggle Agent Pane",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.newFile",
    "label": "File: New File",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": null,
    "when": "workbench.view.explorer"
  },
  {
    "id": "explorer.newFolder",
    "label": "File: New Folder",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": null,
    "when": "workbench.view.explorer"
  },
  {
    "id": "file.rename",
    "label": "File: Rename",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "file.delete",
    "label": "File: Delete",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.cut",
    "label": "Explorer: Cut",
    "category": "Explorer",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.copy",
    "label": "Explorer: Copy",
    "category": "Explorer",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.paste",
    "label": "Explorer: Paste",
    "category": "Explorer",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.duplicate",
    "label": "Explorer: Duplicate",
    "category": "Explorer",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.refresh",
    "label": "Explorer: Refresh",
    "category": "Explorer",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "explorer.collapseAll",
    "label": "Explorer: Collapse All",
    "category": "Explorer",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "copyFilePath",
    "label": "File: Copy Path",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "copyRelativeFilePath",
    "label": "File: Copy Relative Path",
    "category": "File",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "editor.action.commentLine",
    "label": "Edit: Toggle Line Comment",
    "category": "Edit",
    "owner": "__builtin__",
    "keybinding": "Ctrl+/",
    "when": "editorTextFocus"
  },
  {
    "id": "workbench.action.terminal.toggleTerminal",
    "label": "View: Toggle Terminal",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+`",
    "when": null
  },
  {
    "id": "mrcode.agent.center",
    "label": "OpenCode: Open Center",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.commands",
    "label": "OpenCode: Show Commands",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.chat",
    "label": "Forge Agent: Open Chat",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.planTab",
    "label": "Forge Agent: Open Plan",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.changes",
    "label": "Forge Agent: Open Changes",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.context",
    "label": "Forge Agent: Open Context",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.models",
    "label": "OpenCode: Manage Models",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.agents",
    "label": "OpenCode: Manage Agents",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.integrations",
    "label": "OpenCode: Manage Integrations",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.mcp",
    "label": "OpenCode: Manage MCP Servers",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.plugins",
    "label": "OpenCode: Manage Plugins",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.permissions",
    "label": "OpenCode: Saved Permissions",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.skills",
    "label": "OpenCode: Show Skills",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.config",
    "label": "OpenCode: Show Configuration",
    "category": "OpenCode",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.compact",
    "label": "Agent: Compact Session",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.fork",
    "label": "Agent: Fork Session",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.renameSession",
    "label": "Agent: Rename Session",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "mrcode.agent.deleteSession",
    "label": "Agent: Delete Session",
    "category": "Agent",
    "owner": "__builtin__",
    "keybinding": null,
    "when": null
  },
  {
    "id": "workbench.action.zoomIn",
    "label": "View: Zoom In",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+=",
    "when": null
  },
  {
    "id": "workbench.action.zoomOut",
    "label": "View: Zoom Out",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+-",
    "when": null
  },
  {
    "id": "workbench.action.zoomReset",
    "label": "View: Reset Zoom",
    "category": "View",
    "owner": "__builtin__",
    "keybinding": "Ctrl+0",
    "when": null
  }
];

export function builtinKeybindings(platform: string): BuiltinKeybinding[] {
  const modifier = platform === 'macos' ? 'Cmd' : 'Ctrl';
  return [
  {
    "command": "file.save",
    "key": "{MOD}+S",
    "when": "activeEditor",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "file.saveAll",
    "key": "{MOD}+K {MOD}+S",
    "when": "activeEditor",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "file.close",
    "key": "{MOD}+W",
    "when": "activeEditor",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "file.closeAll",
    "key": "{MOD}+K {MOD}+W",
    "when": "activeEditor",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "view.toggleSidebar",
    "key": "{MOD}+B",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "view.togglePanel",
    "key": "{MOD}+J",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.files.newUntitledFile",
    "key": "{MOD}+N",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.newWindow",
    "key": "{MOD}+Shift+N",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.terminal.toggleTerminal",
    "key": "{MOD}+`",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "editor.action.formatDocument",
    "key": "Shift+Alt+F",
    "when": "editorTextFocus",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.showCommands",
    "key": "{MOD}+Shift+P",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.quickOpen",
    "key": "{MOD}+P",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.showAllSymbols",
    "key": "{MOD}+T",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.view.explorer",
    "key": "{MOD}+Shift+E",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.findInFiles",
    "key": "{MOD}+Shift+F",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.view.scm",
    "key": "{MOD}+Shift+G",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.view.extensions",
    "key": "{MOD}+Shift+X",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.openSettings",
    "key": "{MOD}+,",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "mrcode.toggleResourceMetrics",
    "key": "{MOD}+Shift+M",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.reloadWindow",
    "key": "{MOD}+R",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "editor.action.startFindReplaceAction",
    "key": "{MOD}+H",
    "when": "editorTextFocus",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "actions.find",
    "key": "{MOD}+F",
    "when": "editorTextFocus",
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.navigateBack",
    "key": "{MOD}+Alt+Left",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  },
  {
    "command": "workbench.action.navigateForward",
    "key": "{MOD}+Alt+Right",
    "when": null,
    "platform": null,
    "owner": "__builtin__"
  }
].map((binding) => ({
    ...binding,
    key: binding.key.replace(/\{MOD\}/g, modifier),
  }));
}

export const BUILTIN_MENU_ITEMS: BuiltinMenuItem[] = [
  {
    "command": "editor.action.formatDocument",
    "location": "editor/context",
    "when": null,
    "group": "1_modification",
    "title": "Format Document",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "editor.action.commentLine",
    "location": "editor/context",
    "when": null,
    "group": "1_modification",
    "title": "Toggle Line Comment",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "editor.action.clipboardCutAction",
    "location": "editor/context",
    "when": null,
    "group": "3_cutcopypaste",
    "title": "Cut",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "editor.action.clipboardCopyAction",
    "location": "editor/context",
    "when": null,
    "group": "3_cutcopypaste",
    "title": "Copy",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "editor.action.clipboardPasteAction",
    "location": "editor/context",
    "when": null,
    "group": "3_cutcopypaste",
    "title": "Paste",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "editor.action.selectAll",
    "location": "editor/context",
    "when": null,
    "group": "3_cutcopypaste",
    "title": "Select All",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "actions.find",
    "location": "editor/context",
    "when": null,
    "group": "4_find",
    "title": "Find",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "explorer.newFile",
    "location": "explorer/context",
    "when": null,
    "group": "1_new",
    "title": "New File",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "explorer.newFolder",
    "location": "explorer/context",
    "when": null,
    "group": "1_new",
    "title": "New Folder",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "file.delete",
    "location": "explorer/context",
    "when": null,
    "group": "2_workspace",
    "title": "Delete",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "file.rename",
    "location": "explorer/context",
    "when": null,
    "group": "2_workspace",
    "title": "Rename",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "explorer.cut",
    "location": "explorer/context",
    "when": null,
    "group": "5_cutcopypaste",
    "title": "Cut",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "explorer.copy",
    "location": "explorer/context",
    "when": null,
    "group": "5_cutcopypaste",
    "title": "Copy",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "explorer.paste",
    "location": "explorer/context",
    "when": null,
    "group": "5_cutcopypaste",
    "title": "Paste",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "explorer.duplicate",
    "location": "explorer/context",
    "when": null,
    "group": "5_cutcopypaste",
    "title": "Duplicate",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "copyFilePath",
    "location": "explorer/context",
    "when": null,
    "group": "5_cutcopypaste",
    "title": "Copy Path",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  },
  {
    "command": "copyRelativeFilePath",
    "location": "explorer/context",
    "when": null,
    "group": "5_cutcopypaste",
    "title": "Copy Relative Path",
    "icon": null,
    "owner": "__builtin__",
    "alt": null
  }
];

export function createBuiltinActivityItems() {
  return [
    { id: 'explorer', owner: '__core__', title: 'Explorer', icon: 'folder', priority: 1000, visible: true },
    { id: 'agent', owner: '__core__', title: 'Agent', icon: 'robot', priority: 950, visible: true },
    { id: 'search', owner: '__core__', title: 'Search', icon: 'search', priority: 900, visible: true },
    { id: 'scm', owner: '__core__', title: 'Source Control', icon: 'git-branch', priority: 800, visible: true },
    { id: 'debug', owner: '__core__', title: 'Run and Debug', icon: 'bug', priority: 700, visible: true },
    { id: 'extensions', owner: '__core__', title: 'Extensions', icon: 'puzzle', priority: 600, visible: true },
  ];
}
