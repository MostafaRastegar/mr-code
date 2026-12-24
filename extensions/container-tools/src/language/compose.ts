import * as vscode from 'vscode';

const TOP_LEVEL_KEYS: Record<string, string> = {
  services: 'Define the services that make up the application.',
  volumes: 'Named volumes that services can reference.',
  networks: 'Networks that services can join.',
  configs: 'Config files that can be mounted into services.',
  secrets: 'Secrets that can be mounted into services.',
  name: 'Project name used for container, network, and volume naming.',
  include: 'Include other Compose files.',
};

const SERVICE_KEYS: Record<string, string> = {
  image: 'Image to start the container from. Can be a repository/tag or digest.',
  build: 'Configuration for building the Docker image from source.',
  ports: 'Expose container ports to the host. Format: "HOST:CONTAINER" or just "CONTAINER".',
  environment: 'Environment variables to set in the container (map or list form).',
  env_file: 'Load environment variables from a file.',
  volumes: 'Mount host paths or named volumes into the service.',
  command: 'Override the default command declared by the image.',
  entrypoint: 'Override the default entrypoint of the image.',
  depends_on: 'Express dependency between services so they start in order.',
  restart: 'Restart policy: "no", always, on-failure, or unless-stopped.',
  container_name: 'Specify a custom container name instead of a generated one.',
  healthcheck: 'Configure how Compose checks whether the service is healthy.',
  networks: 'Networks the service joins.',
  labels: 'Add metadata to the container as key-value pairs.',
  expose: 'Expose ports internally without publishing them to the host.',
  deploy: 'Deployment and resource configuration (replicas, resources, etc.).',
  working_dir: 'Working directory inside the container.',
  user: 'User or UID to run the container process as.',
  hostname: 'Custom hostname for the container.',
  logging: 'Logging configuration for the service.',
  extra_hosts: 'Add host-to-IP mappings in /etc/hosts.',
  secrets: 'Grant access to secrets defined at the top level.',
  configs: 'Grant access to configs defined at the top level.',
  profiles: 'Assign the service to named profiles so it only runs when selected.',
  scale: 'Number of containers to run for the service.',
  stop_grace_period: 'Time to wait before forcefully stopping a container.',
  init: 'Run an init process inside the container.',
  privileged: 'Give extended privileges to the container.',
  stdin_open: 'Keep STDIN open for interactive use.',
  tty: 'Allocate a pseudo-TTY.',
  domainname: 'Custom domain name for the container.',
  platform: 'Target platform for the container (for example linux/amd64).',
  runtime: 'Runtime to use for the container.',
  security_opt: 'Override the default labeling scheme for the container.',
  cap_add: 'Add Linux capabilities.',
  cap_drop: 'Drop Linux capabilities.',
  dns: 'Custom DNS servers.',
  tmpfs: 'Mount a temporary filesystem.',
  pid: 'PID namespace mode.',
  ipc: 'IPC namespace mode.',
  ulimits: 'Override the default ulimits for the container.',
};

const RESTART_VALUES = ['no', 'always', 'on-failure', 'unless-stopped'];

interface ParsedLine {
  index: number;
  indent: number;
  text: string;
  key?: string;
  value?: string;
}

function parseLines(lines: string[]): ParsedLine[] {
  const result: ParsedLine[] = [];
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;
    const text = raw.trim();
    const match = /^([A-Za-z0-9_.-]+)\s*:(.*)$/.exec(text);
    if (match) {
      result.push({ index, indent, text, key: match[1], value: match[2].trim() });
    } else {
      result.push({ index, indent, text });
    }
  }
  return result;
}

function isComposeDocument(document: vscode.TextDocument): boolean {
  const name = document.fileName.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  return (
    document.languageId === 'dockercompose' ||
    /^(docker-)?compose(\.[a-z0-9_-]+)?\.ya?ml$/.test(name) ||
    /compose.*\.ya?ml$/.test(name)
  );
}

function wordAt(lineText: string, character: number): { word: string; start: number; end: number } {
  let start = character;
  let end = character;
  while (start > 0 && /[A-Za-z0-9_.-]/.test(lineText[start - 1])) start--;
  while (end < lineText.length && /[A-Za-z0-9_.-]/.test(lineText[end])) end++;
  return { word: lineText.slice(start, end), start, end };
}

function enclosingSection(parsed: ParsedLine[], line: number): { topKey?: string; serviceKey?: string } {
  let topKey: string | undefined;
  let serviceKey: string | undefined;
  for (const item of parsed) {
    if (item.index > line) break;
    if (item.indent === 0 && item.key) {
      topKey = item.key;
      serviceKey = undefined;
    } else if (item.indent === 2 && item.key && topKey === 'services') {
      serviceKey = item.key;
    }
  }
  return { topKey, serviceKey };
}

function validateCompose(document: vscode.TextDocument): vscode.Diagnostic[] {
  const diagnostics: vscode.Diagnostic[] = [];
  const rawLines: string[] = [];
  for (let i = 0; i < document.lineCount; i++) rawLines.push(document.lineAt(i).text);
  const parsed = parseLines(rawLines);

  for (let i = 0; i < document.lineCount; i++) {
    const raw = rawLines[i];
    if (/^\t/.test(raw)) {
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(i, 0, i, 1),
        'YAML indentation must use spaces, not tabs.',
        vscode.DiagnosticSeverity.Warning
      );
      diagnostic.source = 'compose';
      diagnostics.push(diagnostic);
    }
  }

  const serviceNames = new Set<string>();
  const serviceBlocks = new Map<string, { line: number; hasImage: boolean; hasBuild: boolean }>();
  let currentService: string | null = null;

  for (const item of parsed) {
    const lineLength = rawLines[item.index].length;
    if (item.indent === 0 && item.key) {
      currentService = null;
      if (item.key === 'version') {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(item.index, 0, item.index, lineLength),
          'The top-level "version" property is obsolete and should be removed.',
          vscode.DiagnosticSeverity.Warning
        );
        diagnostic.source = 'compose';
        diagnostics.push(diagnostic);
      } else if (!(item.key in TOP_LEVEL_KEYS)) {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(item.index, 0, item.index, item.key.length),
          `Unknown top-level Compose key "${item.key}".`,
          vscode.DiagnosticSeverity.Warning
        );
        diagnostic.source = 'compose';
        diagnostics.push(diagnostic);
      }
      continue;
    }
    const section = enclosingSection(parsed, item.index);
    if (item.indent === 2 && item.key && section.topKey === 'services' && section.serviceKey === item.key) {
      const previous = parsed.find((entry) => entry.index < item.index);
      currentService = item.key;
      if (serviceNames.has(item.key)) {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(item.index, 2, item.index, lineLength),
          `Duplicate service name "${item.key}".`,
          vscode.DiagnosticSeverity.Warning
        );
        diagnostic.source = 'compose';
        diagnostics.push(diagnostic);
      }
      serviceNames.add(item.key);
      serviceBlocks.set(item.key, { line: item.index, hasImage: false, hasBuild: false });
      continue;
    }
    if (currentService && item.indent >= 4 && item.key) {
      if (item.key === 'image') serviceBlocks.get(currentService)!.hasImage = true;
      if (item.key === 'build') serviceBlocks.get(currentService)!.hasBuild = true;
      if (item.key === 'restart' && item.value && !RESTART_VALUES.includes(item.value.replace(/["']/g, ''))) {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(item.index, item.indent, item.index, lineLength),
          `Unexpected restart policy "${item.value}". Expected one of: ${RESTART_VALUES.join(', ')}.`,
          vscode.DiagnosticSeverity.Warning
        );
        diagnostic.source = 'compose';
        diagnostics.push(diagnostic);
      }
    }
  }

  for (const [name, block] of serviceBlocks) {
    if (!block.hasImage && !block.hasBuild) {
      const line = rawLines[block.line] ?? name;
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(block.line, 2, block.line, line.length),
        `Service "${name}" must define either "image" or "build".`,
        vscode.DiagnosticSeverity.Warning
      );
      diagnostic.source = 'compose';
      diagnostics.push(diagnostic);
    }
  }

  return diagnostics;
}

function keyCompletions(keys: Record<string, string>, range: vscode.Range): vscode.CompletionItem[] {
  return Object.entries(keys).map(([key, description]) => {
    const item = new vscode.CompletionItem(key, vscode.CompletionItemKind.Property);
    item.detail = 'Compose';
    item.documentation = description;
    item.range = range;
    item.insertText = key;
    return item;
  });
}

export function registerComposeSupport(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection('containers-compose');

  const validate = (document: vscode.TextDocument) => {
    if (!isComposeDocument(document)) return;
    collection.set(document.uri, validateCompose(document));
  };

  const completionProvider: vscode.CompletionItemProvider = {
    provideCompletionItems(document, position) {
      if (!isComposeDocument(document)) return [];
      const lineText = document.lineAt(position.line).text;
      const before = lineText.slice(0, position.character);
      if (before.includes(':') && !/^\s*[A-Za-z0-9_.-]*$/.test(before)) {
        const valueMatch = /^\s*restart\s*:\s*([A-Za-z-]*)$/.exec(before);
        if (valueMatch) {
          const typed = valueMatch[1];
          const start = position.character - typed.length;
          const range = new vscode.Range(position.line, start, position.line, position.character);
          return RESTART_VALUES.map((value) => {
            const item = new vscode.CompletionItem(value, vscode.CompletionItemKind.Value);
            item.range = range;
            return item;
          });
        }
        return [];
      }
      const indent = before.length - before.trimStart().length;
      const typed = before.trimStart();
      const start = before.length - typed.length;
      const range = new vscode.Range(position.line, start, position.line, position.character);
      const rawLines: string[] = [];
      for (let i = 0; i < document.lineCount; i++) rawLines.push(document.lineAt(i).text);
      const parsed = parseLines(rawLines.filter((_, index) => index < position.line));
      const section = enclosingSection(parsed, position.line);

      if (indent === 0) {
        return keyCompletions(TOP_LEVEL_KEYS, range);
      }
      if (section.topKey === 'services') {
        if (indent <= 2) {
          return keyCompletions(SERVICE_KEYS, range);
        }
        if (indent >= 4) {
          return [];
        }
      }
      return [];
    },
  };

  const hoverProvider: vscode.HoverProvider = {
    provideHover(document, position) {
      if (!isComposeDocument(document)) return null;
      const lineText = document.lineAt(position.line).text;
      const { word, start, end } = wordAt(lineText, position.character);
      if (!word) return null;
      const rawLines: string[] = [];
      for (let i = 0; i < document.lineCount; i++) rawLines.push(document.lineAt(i).text);
      const parsed = parseLines(rawLines);
      const section = enclosingSection(parsed, position.line);
      let description: string | undefined;
      if (lineText.slice(0, position.character).trimStart().startsWith(word + ':') || /^\s*[A-Za-z0-9_.-]+\s*:/.test(lineText)) {
        if (section.topKey === undefined) description = TOP_LEVEL_KEYS[word];
        else if (section.topKey === 'services' && (lineText.length - lineText.trimStart().length) >= 4) description = SERVICE_KEYS[word];
        else if (section.topKey === 'services') description = SERVICE_KEYS[word] ?? TOP_LEVEL_KEYS[word];
      }
      if (!description) return null;
      const range = new vscode.Range(position.line, start, position.line, Math.min(end, lineText.length));
      return new vscode.Hover(new vscode.MarkdownString(`**${word}** — ${description}`), range);
    },
  };

  context.subscriptions.push(
    collection,
    vscode.languages.registerCompletionItemProvider(['yaml', 'dockercompose'], completionProvider),
    vscode.languages.registerHoverProvider(['yaml', 'dockercompose'], hoverProvider),
    vscode.workspace.onDidOpenTextDocument(validate),
    vscode.workspace.onDidChangeTextDocument((event) => validate(event.document)),
    vscode.workspace.onDidSaveTextDocument(validate)
  );

  for (const document of vscode.workspace.textDocuments) {
    validate(document);
  }
}
