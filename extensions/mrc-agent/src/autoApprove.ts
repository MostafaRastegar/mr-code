import * as os from 'node:os';
import * as path from 'node:path';

export interface AutoApproveSettings {
  readProject: boolean;
  readAll: boolean;
  editProject: boolean;
  editAll: boolean;
  executeSafe: boolean;
  executeAll: boolean;
  gitCommit: boolean;
  gitPush: boolean;
  browser: boolean;
  mcp: boolean;
  notifications: boolean;
  yolo: boolean;
}

export const AUTO_APPROVE_KEYS = [
  'readProject',
  'readAll',
  'editProject',
  'editAll',
  'executeSafe',
  'executeAll',
  'gitCommit',
  'gitPush',
  'browser',
  'mcp',
  'notifications',
  'yolo',
] as const;

export type AutoApproveSettingKey = (typeof AUTO_APPROVE_KEYS)[number];

export const WORKSPACE_AUTO_APPROVE_KEYS = [
  'readProject',
  'readAll',
  'editProject',
  'editAll',
  'executeSafe',
  'executeAll',
  'gitCommit',
  'gitPush',
] as const satisfies readonly AutoApproveSettingKey[];

export const GLOBAL_AUTO_APPROVE_KEYS = [
  'browser',
  'mcp',
  'notifications',
  'yolo',
] as const satisfies readonly AutoApproveSettingKey[];

export type WorkspaceAutoApproveKey = (typeof WORKSPACE_AUTO_APPROVE_KEYS)[number];
export type GlobalAutoApproveKey = (typeof GLOBAL_AUTO_APPROVE_KEYS)[number];

export const DEFAULT_AUTO_APPROVE_SETTINGS: AutoApproveSettings = {
  readProject: true,
  readAll: false,
  editProject: true,
  editAll: false,
  executeSafe: true,
  executeAll: false,
  gitCommit: false,
  gitPush: false,
  browser: false,
  mcp: false,
  notifications: false,
  yolo: false,
};

export interface PermissionLike {
  id?: string;
  sessionID?: string;
  sessionId?: string;
  session_id?: string;
  action?: string;
  resources?: string[];
  metadata?: Record<string, unknown> | null;
  message?: string | null;
}

export interface OpenCodePermissionRule {
  action: string;
  resource: string;
  effect: 'allow' | 'deny' | 'ask';
}

export const MANAGED_PERMISSION_ACTIONS = [
  'read',
  'glob',
  'grep',
  'edit',
  'write',
  'patch',
  'shell',
  'bash',
  'external_directory',
  'webfetch',
  'websearch',
  'browser',
] as const;

const MANAGED_PERMISSION_ACTION_SET = new Set<string>(MANAGED_PERMISSION_ACTIONS);

export type AutoApproveCategory =
  | 'yolo'
  | 'read-project'
  | 'read-all'
  | 'edit-project'
  | 'edit-all'
  | 'execute-safe'
  | 'execute-all'
  | 'git-commit'
  | 'git-push'
  | 'browser'
  | 'mcp'
  | 'external-directory'
  | 'ask';

export interface AutoApproveEvaluation {
  approved: boolean;
  category: AutoApproveCategory;
  reason: string;
}

export function isAutoApproveSettingKey(value: unknown): value is AutoApproveSettingKey {
  return typeof value === 'string' && (AUTO_APPROVE_KEYS as readonly string[]).includes(value);
}

export function isWorkspaceAutoApproveKey(value: unknown): value is WorkspaceAutoApproveKey {
  return (
    typeof value === 'string' && (WORKSPACE_AUTO_APPROVE_KEYS as readonly string[]).includes(value)
  );
}

export function isGlobalAutoApproveKey(value: unknown): value is GlobalAutoApproveKey {
  return typeof value === 'string' && (GLOBAL_AUTO_APPROVE_KEYS as readonly string[]).includes(value);
}

export function withLegacyReadPolicy(
  settings: AutoApproveSettings,
  readPermissionPolicy: string
): AutoApproveSettings {
  return readPermissionPolicy === 'allow' ? { ...settings, readProject: true } : settings;
}

export function normalizeAutoApproveSettings(value: unknown): AutoApproveSettings {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const settings = { ...DEFAULT_AUTO_APPROVE_SETTINGS };
  for (const key of AUTO_APPROVE_KEYS) {
    if (typeof record[key] === 'boolean') settings[key] = record[key] as boolean;
  }
  return settings;
}

const BRANCH_DESTRUCTIVE_FLAGS = [
  '--delete',
  '--move',
  '--copy',
  '--force',
  '--edit-description',
  '--set-upstream-to',
  '--unset-upstream',
];

const SAFE_GIT_SUBCOMMANDS = new Set([
  'status',
  'diff',
  'log',
  'show',
  'rev-parse',
  'ls-files',
  'blame',
  'describe',
  'shortlog',
  'grep',
  'cat-file',
  'show-ref',
  'rev-list',
  'name-rev',
  'whatchanged',
  'diff-tree',
  'ls-tree',
]);

const SAFE_SCRIPTS = new Set(['build', 'test', 'lint', 'typecheck', 'check', 'format']);
const SIMPLE_SAFE_COMMANDS = new Set([
  'ls',
  'pwd',
  'cat',
  'head',
  'tail',
  'wc',
  'rg',
  'grep',
  'tree',
  'file',
  'stat',
  'du',
  'df',
  'which',
  'whereis',
  'echo',
  'printf',
]);
const FIND_DANGEROUS_PREFIXES = ['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprintf', '-fls'];

function safeGitCommand(tokens: string[]): boolean {
  const subcommand = tokens[1];
  if (!subcommand) return false;
  if (SAFE_GIT_SUBCOMMANDS.has(subcommand)) return true;
  if (subcommand === 'branch') {
    const args = tokens.slice(2);
    if (args.some((arg) => BRANCH_DESTRUCTIVE_FLAGS.includes(arg))) return false;
    if (
      args.some(
        (arg) =>
          /^-[^-]/.test(arg) &&
          !/^-(?:[arvvl]|a|r|v|vv)$/.test(arg) &&
          /[dDmMcCf]/.test(arg)
      )
    ) {
      return false;
    }
    return true;
  }
  if (subcommand === 'stash') return tokens.length === 3 && tokens[2] === 'list';
  if (subcommand === 'tag') {
    if (tokens.length === 2) return true;
    return (tokens[2] === '-l' || tokens[2] === '--list') && tokens.length <= 4;
  }
  if (subcommand === 'remote') {
    return tokens.length === 2 || (tokens.length === 3 && ['-v', '--verbose'].includes(tokens[2]));
  }
  return false;
}

function safeFindCommand(tokens: string[]): boolean {
  return !tokens.slice(1).some((token) => FIND_DANGEROUS_PREFIXES.some((prefix) => token.startsWith(prefix)));
}

function safePackageCommand(tokens: string[]): boolean {
  const subcommand = tokens[1];
  if (!subcommand) return false;
  if (subcommand === '--version' || subcommand === '-v' || subcommand === '--help') return tokens.length === 2;
  if (subcommand === 'test' || subcommand === 't') return true;
  if (subcommand === 'ls' || subcommand === 'list') return true;
  if (subcommand === 'run') {
    const script = tokens[2];
    return Boolean(script && SAFE_SCRIPTS.has(script));
  }
  if (SAFE_SCRIPTS.has(subcommand)) return true;
  return false;
}

function safeCargoCommand(tokens: string[]): boolean {
  const subcommand = tokens[1];
  if (!subcommand) return false;
  if (['check', 'test', 'build', 'clippy'].includes(subcommand)) return true;
  if (subcommand === 'fmt') return tokens.includes('--check') || tokens.includes('-- --check');
  if (subcommand === 'metadata') return true;
  return false;
}

function safeGoCommand(tokens: string[]): boolean {
  const subcommand = tokens[1];
  return Boolean(subcommand && ['test', 'build', 'vet', 'list'].includes(subcommand));
}

function safeRuntimeVersionOrTest(tokens: string[]): boolean {
  const first = tokens[1];
  const second = tokens[2];
  if (!first) return false;
  if (['--version', '-V', 'version'].includes(first)) return tokens.length === 2;
  if (tokens[0] === 'pytest') return true;
  return first === '-m' && second === 'pytest';
}

export type GitTransferKind = 'commit' | 'push' | 'push-force';

const GIT_PUSH_FORCE_FLAGS = new Set([
  '-f',
  '--force',
  '--force-with-lease',
  '--force-if-includes',
  '--mirror',
  '--delete',
  '-d',
  '--prune',
]);

function hasShellMetacharacters(command: string): boolean {
  return /[;&|<>\n`$]/.test(command);
}

export function tokenizeShellCommand(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    if (quote) {
      if (character === quote) quote = null;
      else current += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (/\s/.test(character)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += character;
  }
  if (current) tokens.push(current);
  return tokens;
}

export function classifyGitTransfer(command: string): GitTransferKind | null {
  const trimmed = command.trim();
  if (!trimmed || hasShellMetacharacters(trimmed)) return null;
  const tokens = tokenizeShellCommand(trimmed);
  if (tokens.length < 2 || tokens[0] !== 'git') return null;
  let index = 1;
  while (index < tokens.length) {
    const token = tokens[index];
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(token)) {
      index += 2;
      continue;
    }
    if (token.startsWith('-')) {
      index += 1;
      continue;
    }
    break;
  }
  const subcommand = tokens[index];
  if (subcommand === 'commit') return 'commit';
  if (subcommand !== 'push') return null;
  const args = tokens.slice(index + 1);
  if (
    args.some(
      (arg) =>
        GIT_PUSH_FORCE_FLAGS.has(arg) ||
        arg.startsWith('--force-with-lease=') ||
        arg.startsWith('+')
    )
  ) {
    return 'push-force';
  }
  return 'push';
}

export function isSafeShellCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  if (/[\u0000-\u0008\u000e-\u001f\u007f]/.test(trimmed)) return false;
  if (/[;&|<>`$()\\'"{}]/.test(trimmed)) return false;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  const executable = tokens[0];
  if (
    executable.includes('=') ||
    executable.includes('/') ||
    executable.includes('\\') ||
    executable.startsWith('.')
  ) {
    return false;
  }
  if (SIMPLE_SAFE_COMMANDS.has(executable)) return true;
  if (executable === 'find') return safeFindCommand(tokens);
  if (executable === 'git') return safeGitCommand(tokens);
  if (executable === 'npm' || executable === 'pnpm' || executable === 'yarn' || executable === 'bun') {
    return safePackageCommand(tokens);
  }
  if (executable === 'cargo') return safeCargoCommand(tokens);
  if (executable === 'go') return safeGoCommand(tokens);
  if (executable === 'pytest') return true;
  if (executable === 'python' || executable === 'python3' || executable === 'node' || executable === 'deno') {
    return safeRuntimeVersionOrTest(tokens);
  }
  return false;
}

function normalizeResourcePath(resource: string): string {
  let value = resource.trim();
  if (value.startsWith('file://')) {
    try {
      const url = new URL(value);
      value = decodeURIComponent(url.pathname);
      if (/^\/[A-Za-z]:\//.test(value)) value = value.slice(1);
    } catch {
      value = value.replace(/^file:\/\//, '');
    }
  }
  const home = process.env.HOME || os.homedir();
  if (value.startsWith('~/') || value === '~') {
    value = path.join(home, value.slice(1));
  } else if (value.startsWith('$HOME/') || value === '$HOME') {
    value = path.join(home, value.slice(5));
  }
  return value;
}

function canonicalPath(value: string, root: string, caseInsensitive: boolean): string {
  const resolved = path.resolve(root, normalizeResourcePath(value).replace(/\\/g, '/'));
  return caseInsensitive ? resolved.toLowerCase() : resolved;
}

export function isPathInsideWorkspace(resource: string, workspaceRoot: string | null): boolean {
  if (!workspaceRoot) return false;
  if (!resource.trim()) return false;
  const caseInsensitive = process.platform === 'win32';
  try {
    const root = path.resolve(workspaceRoot);
    const candidate = canonicalPath(resource, root, caseInsensitive);
    const normalizedRoot = caseInsensitive ? root.toLowerCase() : root;
    const relative = path.relative(normalizedRoot, candidate);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
  } catch {
    return false;
  }
}

const KNOWN_BUILTIN_ACTIONS = new Set([
  'read',
  'edit',
  'write',
  'patch',
  'glob',
  'grep',
  'shell',
  'bash',
  'subagent',
  'skill',
  'question',
  'webfetch',
  'websearch',
  'generate_image',
  'external_directory',
  'execute',
  'doom_loop',
  'lsp',
]);

function isMcpAction(action: string, mcpServers: string[] = []): boolean {
  if (action === 'opencode_list_mcp_resources' || action === 'opencode_read_mcp_resource') return true;
  if (KNOWN_BUILTIN_ACTIONS.has(action)) return false;
  const normalizedServers = mcpServers
    .map((server) => server.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase())
    .filter(Boolean);
  if (normalizedServers.some((server) => action.startsWith(`${server}_`))) return true;
  return /^[a-z0-9-]+_[a-z0-9_-]+$/.test(action);
}

function allResources(
  resources: string[],
  predicate: (resource: string) => boolean
): boolean {
  return resources.length > 0 && resources.every(predicate);
}

function denied(reason: string): AutoApproveEvaluation {
  return { approved: false, category: 'ask', reason };
}

function approved(category: AutoApproveCategory, reason: string): AutoApproveEvaluation {
  return { approved: true, category, reason };
}

export function evaluateAutoApproval(
  permission: PermissionLike,
  settings: AutoApproveSettings,
  options: { workspaceRoot: string | null; mcpServers?: string[] } = { workspaceRoot: null }
): AutoApproveEvaluation {
  if (settings.yolo) {
    return approved('yolo', 'YOLO Mode auto-approves all permission requests');
  }

  const action = String(permission.action ?? '').trim().toLowerCase();
  const resources = Array.isArray(permission.resources)
    ? permission.resources.filter((item): item is string => typeof item === 'string')
    : [];
  const workspaceRoot = options.workspaceRoot;

  if (action === 'read' || action === 'glob' || action === 'grep') {
    if (!settings.readProject) return denied('Read project files is disabled');
    const allInside = allResources(resources, (resource) => isPathInsideWorkspace(resource, workspaceRoot));
    if (allInside) return approved('read-project', 'Read access inside the workspace');
    if (action === 'read' && settings.readAll) {
      return approved('read-all', 'Read all files is enabled');
    }
    if ((action === 'glob' || action === 'grep') && settings.readAll) {
      const outside = resources.some((resource) => {
        const normalized = normalizeResourcePath(resource);
        return path.isAbsolute(normalized) || resource.startsWith('..');
      });
      if (outside) return approved('read-all', 'Read all files is enabled');
    }
    return denied('Request is outside the workspace or Read all files is disabled');
  }

  if (action === 'edit' || action === 'write' || action === 'patch') {
    if (!settings.editProject) return denied('Edit project files is disabled');
    const allInside = allResources(resources, (resource) => isPathInsideWorkspace(resource, workspaceRoot));
    if (allInside) return approved('edit-project', 'Edit access inside the workspace');
    if (settings.editAll) return approved('edit-all', 'Edit all files is enabled');
    return denied('Request is outside the workspace or Edit all files is disabled');
  }

  if (action === 'shell' || action === 'bash') {
    const transfers = resources.map(classifyGitTransfer);
    if (resources.length > 0 && transfers.every((kind) => kind === 'commit')) {
      if (settings.gitCommit) return approved('git-commit', 'Git commit is enabled');
      return denied('Git commit is disabled');
    }
    if (resources.length > 0 && transfers.every((kind) => kind === 'push')) {
      if (settings.gitPush) return approved('git-push', 'Git push is enabled');
      return denied('Git push is disabled');
    }
    if (!settings.executeSafe) return denied('Execute safe commands is disabled');
    if (allResources(resources, isSafeShellCommand)) {
      return approved('execute-safe', 'Safe shell command');
    }
    if (settings.executeAll) return approved('execute-all', 'Execute all commands is enabled');
    return denied('Command requires approval or Execute all commands is disabled');
  }

  if (action === 'external_directory') {
    if (
      settings.readProject &&
      settings.readAll &&
      settings.editProject &&
      settings.editAll
    ) {
      return approved('external-directory', 'External read and edit access is enabled');
    }
    return denied('External directory access requires both Read all files and Edit all files');
  }

  if (action === 'webfetch' || action === 'websearch' || action === 'browser' || action.startsWith('browser.')) {
    if (settings.browser) return approved('browser', 'Browser tool access is enabled');
    return denied('Use the browser is disabled');
  }

  if (isMcpAction(action, options.mcpServers)) {
    if (settings.mcp) return approved('mcp', 'MCP server access is enabled');
    return denied('Use MCP servers is disabled');
  }

  return denied('Action is not auto-approved');
}

export function buildWorkspacePermissionRules(
  excludedActions?: ReadonlySet<string>
): OpenCodePermissionRule[] {
  return MANAGED_PERMISSION_ACTIONS.filter(
    (action) => !excludedActions?.has(action)
  ).map((action) => ({
    action,
    resource: '*',
    effect: 'ask' as const,
  }));
}

export function managedActionsDeniedByRules(rules: unknown): Set<string> {
  const denied = new Set<string>();
  for (const rule of normalizePermissionRules(rules)) {
    if (rule.effect !== 'deny') continue;
    if (rule.action === '*') {
      for (const action of MANAGED_PERMISSION_ACTIONS) denied.add(action);
      continue;
    }
    if (MANAGED_PERMISSION_ACTION_SET.has(rule.action)) denied.add(rule.action);
  }
  return denied;
}

export function normalizePermissionRules(value: unknown): OpenCodePermissionRule[] {
  if (!Array.isArray(value)) return [];
  const rules: OpenCodePermissionRule[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const action = typeof record.action === 'string' ? record.action.trim() : '';
    const resource = typeof record.resource === 'string' ? record.resource : '';
    const effect = record.effect;
    if (!action || !resource) continue;
    if (effect !== 'allow' && effect !== 'deny' && effect !== 'ask') continue;
    rules.push({ action, resource, effect });
  }
  return rules;
}

export function isManagedPermissionRule(rule: OpenCodePermissionRule): boolean {
  return (
    rule.resource === '*' &&
    rule.effect === 'ask' &&
    MANAGED_PERMISSION_ACTION_SET.has(rule.action)
  );
}

export function mergeSessionPermissionRules(
  existing: unknown,
  managed: OpenCodePermissionRule[]
): OpenCodePermissionRule[] {
  const base = normalizePermissionRules(existing).filter(
    (rule) => !isManagedPermissionRule(rule)
  );
  return [...base, ...managed];
}

export function samePermissionRules(
  left: OpenCodePermissionRule[],
  right: OpenCodePermissionRule[]
): boolean {
  if (left.length !== right.length) return false;
  return left.every(
    (rule, index) =>
      rule.action === right[index].action &&
      rule.resource === right[index].resource &&
      rule.effect === right[index].effect
  );
}

export function describePermission(permission: PermissionLike): string {
  const action = String(permission.action ?? 'permission');
  const resources = Array.isArray(permission.resources)
    ? permission.resources.filter((item): item is string => typeof item === 'string')
    : [];
  const preview = resources.slice(0, 2).join(', ');
  if (!preview) return action;
  const more = resources.length > 2 ? ` +${resources.length - 2}` : '';
  const truncated = preview.length > 120 ? `${preview.slice(0, 117)}...` : preview;
  return `${action}: ${truncated}${more}`;
}
