#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiFile = path.join(root, 'extension-host/src/api/vscode.ts');

function parseArgs(argv) {
  const args = { dir: path.join(os.homedir(), '.vscode', 'extensions'), json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) {
      args.dir = path.resolve(argv[++i]);
    } else if (arg === '--json') {
      args.json = true;
    }
  }
  return args;
}

function extractSurface(source) {
  const surface = {};
  const namespaces = [
    'window',
    'commands',
    'workspace',
    'languages',
    'env',
    'extensions',
    'debug',
    'tasks',
    'scm',
    'authentication',
    'notebooks',
    'comments',
    'tests',
    'lm',
  ];

  for (const name of namespaces) {
    const match = new RegExp(`export const ${name}\\b[^=]*=\\s*\\{`).exec(source);
    if (!match) continue;
    let index = match.index + match[0].length;
    let depth = 1;
    while (index < source.length && depth > 0) {
      if (source[index] === '{') depth++;
      else if (source[index] === '}') depth--;
      index++;
    }
    const block = source.slice(match.index + match[0].length, index - 1);
    const members = new Set();
    const memberPattern = /^\s*(?:(?:get|async)\s+)?([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*[:(]/gm;
    let member;
    while ((member = memberPattern.exec(block))) {
      members.add(member[1]);
    }
    surface[name] = members;
  }

  const knownTopLevel = [
    'CancellationTokenSource',
    'EventEmitter',
    'Disposable',
    'Uri',
    'Range',
    'Position',
    'Location',
    'MarkdownString',
    'ThemeColor',
    'ThemeIcon',
    'ConfigurationTarget',
    'ExtensionMode',
    'StatusBarAlignment',
    'ViewColumn',
    'TreeItem',
    'TreeItemCollapsibleState',
    'CompletionItem',
    'CompletionItemKind',
    'Hover',
    'CodeAction',
    'CodeActionKind',
    'Diagnostic',
    'DiagnosticSeverity',
    'DocumentSymbol',
    'SymbolKind',
    'SymbolInformation',
    'WorkspaceSymbol',
    'WorkspaceEdit',
    'Selection',
    'TextEdit',
    'SnippetString',
    'FileType',
    'FileStat',
    'FilePermission',
    'FileSystemError',
    'ProgressLocation',
    'QuickPickItem',
    'QuickPickItemKind',
    'InputBoxOptions',
    'WebviewPanel',
    'Terminal',
    'Pseudoterminal',
    'TerminalExitReason',
    'TerminalExitStatus',
    'TerminalDimensions',
    'TerminalShellExecution',
    'Task',
    'TaskDefinition',
    'TaskProvider',
    'TaskGroup',
    'TaskRevealKind',
    'TaskPanelKind',
    'ProcessExecution',
    'ShellExecution',
    'CustomExecution',
    'DebugConfiguration',
    'DebugSession',
    'Breakpoint',
    'SourceBreakpoint',
    'FunctionBreakpoint',
    'CodeLens',
    'DocumentLink',
    'SignatureHelp',
    'SignatureInformation',
    'ParameterInformation',
    'InlayHint',
    'InlayHintKind',
    'FoldingRange',
    'FoldingRangeKind',
    'SelectionRange',
    'CallHierarchyItem',
    'TypeHierarchyItem',
    'Color',
    'ColorInformation',
    'ColorPresentation',
    'SemanticTokens',
    'SemanticTokensBuilder',
    'SemanticTokensLegend',
    'DocumentHighlight',
    'DocumentHighlightKind',
    'RelativePattern',
    'EnvironmentVariableCollection',
    'EnvironmentVariableMutatorType',
    'CancellationError',
    'l10n',
    'LogLevel',
    'ExtensionKind',
    'UIKind',
    'TelemetryLogger',
    'TelemetrySender',
    'TelemetryLoggerOptions',
    'AuthenticationSession',
    'AuthenticationProvider',
    'CommentMode',
    'CommentThreadCollapsibleState',
    'NotebookCellKind',
    'TestRunProfileKind',
    'LanguageStatusSeverity',
    'InlineCompletionItem',
    'InlineCompletionList',
    'LinkedEditingRanges',
    'SymbolTag',
    'ExtensionContext',
    'OutputChannel',
    'TreeDataProvider',
    'TreeView',
    'StatusBarItem',
    'SourceControl',
    'SourceControlResourceGroup',
    'SourceControlResourceState',
    'SourceControlInputBox',
    'CommentController',
    'CommentThread',
    'Comment',
    'NotebookCell',
    'NotebookCellData',
    'NotebookCellExecution',
    'NotebookCellOutput',
    'NotebookCellOutputItem',
    'NotebookController',
    'NotebookDocument',
    'TestController',
    'TestItem',
    'TestRun',
    'TestRunProfile',
    'TestRunRequest',
    'QuickPick',
    'InputBox',
    'TextDocument',
    'TextEditor',
    'FileSystemWatcher',
    'Memento',
    'WebviewOptions',
    'WebviewPanelOptions',
  ];
  surface.top = new Set(knownTopLevel);

  const exportPattern = /^export (?:class|function|const|interface|enum|type|namespace) ([A-Za-z_$][\w$]*)/gm;
  let exported;
  while ((exported = exportPattern.exec(source))) {
    surface.top.add(exported[1]);
  }

  return surface;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listJsFiles(dir) {
  const files = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(js|cjs|mjs)$/.test(entry.name)) {
        try {
          if (fs.statSync(full).size < 15 * 1024 * 1024) files.push(full);
        } catch {
          // ignore unreadable files
        }
      }
    }
  }
  return files;
}

function scanExtension(extensionDir, surface) {
  const pkg = readJson(path.join(extensionDir, 'package.json'));
  if (!pkg) return null;

  const usage = new Map();
  const topLevel = new Set();
  let requiresVscode = false;

  for (const file of listJsFiles(extensionDir)) {
    let content;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (!content.includes('vscode')) continue;
    if (/require\(\s*['"]vscode['"]\s*\)|from\s+['"]vscode['"]|import\s+\*\s+as\s+vscode/.test(content)) {
      requiresVscode = true;
    }
    const pattern = /\bvscode\.([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?/g;
    let match;
    while ((match = pattern.exec(content))) {
      const ns = match[1];
      const member = match[2];
      if (member) {
        if (!usage.has(ns)) usage.set(ns, new Set());
        usage.get(ns).add(member);
      } else {
        topLevel.add(ns);
      }
    }
  }

  const missing = [];
  for (const [ns, members] of usage) {
    const known = surface[ns];
    if (!known) continue;
    for (const member of members) {
      if (!known.has(member)) missing.push(`${ns}.${member}`);
    }
  }
  const missingTop = [...topLevel].filter(
    (name) =>
      !surface.top.has(name) &&
      !Object.prototype.hasOwnProperty.call(surface, name) &&
      /^[A-Z]/.test(name),
  );

  return {
    id: pkg.publisher && pkg.name ? `${pkg.publisher}.${pkg.name}` : path.basename(extensionDir),
    version: pkg.version ?? '0.0.0',
    dir: extensionDir,
    requiresVscode,
    missing: [...new Set(missing)].sort(),
    missingTop: missingTop.sort(),
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(apiFile)) {
    console.error(`vscode shim not found: ${apiFile}`);
    process.exit(1);
  }
  if (!fs.existsSync(args.dir)) {
    console.error(`extensions directory not found: ${args.dir}`);
    process.exit(1);
  }

  const surface = extractSurface(fs.readFileSync(apiFile, 'utf8'));
  const extensions = [];
  for (const entry of fs.readdirSync(args.dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const report = scanExtension(path.join(args.dir, entry.name), surface);
    if (report) extensions.push(report);
  }
  extensions.sort((a, b) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version));

  if (args.json) {
    console.log(JSON.stringify({ dir: args.dir, extensions }, null, 2));
    return;
  }

  console.log(`Extensions directory: ${args.dir}`);
  console.log(`Scanned ${extensions.length} extension directories`);
  for (const ext of extensions) {
    const gaps = [...ext.missing, ...ext.missingTop];
    const label = gaps.length === 0 ? 'OK' : `${gaps.length} gap(s)`;
    console.log(`\n${ext.id}@${ext.version} [${label}]`);
    if (gaps.length > 0) console.log(`  ${gaps.join(', ')}`);
  }
}

main();
