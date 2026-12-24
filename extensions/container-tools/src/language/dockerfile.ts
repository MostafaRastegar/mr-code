import * as vscode from 'vscode';

interface InstructionDoc {
  name: string;
  summary: string;
  usage: string;
}

const INSTRUCTIONS: InstructionDoc[] = [
  { name: 'FROM', summary: 'Create a new build stage from a base image.', usage: 'FROM <image>[:<tag>] [AS <name>]' },
  { name: 'RUN', summary: 'Execute a command in a new layer on top of the current image.', usage: 'RUN <command>' },
  { name: 'CMD', summary: 'Provide defaults for an executing container.', usage: 'CMD ["executable","param1"]' },
  { name: 'LABEL', summary: 'Add metadata to an image as key-value pairs.', usage: 'LABEL key=value' },
  { name: 'MAINTAINER', summary: 'Set the Author field of the generated images (deprecated, use LABEL).', usage: 'MAINTAINER <name>' },
  { name: 'EXPOSE', summary: 'Inform Docker that the container listens on the specified ports.', usage: 'EXPOSE <port>[/<protocol>]' },
  { name: 'ENV', summary: 'Set environment variables.', usage: 'ENV <key>=<value>' },
  { name: 'ADD', summary: 'Copy files, directories, or remote URLs into the image.', usage: 'ADD <src> <dest>' },
  { name: 'COPY', summary: 'Copy files or directories from the build context into the image.', usage: 'COPY [--from=<stage>] <src> <dest>' },
  { name: 'ENTRYPOINT', summary: 'Configure the container to run as an executable.', usage: 'ENTRYPOINT ["executable","param1"]' },
  { name: 'VOLUME', summary: 'Create a mount point with the specified name.', usage: 'VOLUME ["/data"]' },
  { name: 'USER', summary: 'Set the user name or UID to use when running the image.', usage: 'USER <user>[:<group>]' },
  { name: 'WORKDIR', summary: 'Set the working directory for any subsequent instructions.', usage: 'WORKDIR /path/to/workdir' },
  { name: 'ARG', summary: 'Define a build-time variable passed with --build-arg.', usage: 'ARG <name>[=<default>]' },
  { name: 'ONBUILD', summary: 'Add a trigger instruction executed when the image is used as a base.', usage: 'ONBUILD <instruction>' },
  { name: 'STOPSIGNAL', summary: 'Set the system call signal sent to the container to exit.', usage: 'STOPSIGNAL <signal>' },
  { name: 'HEALTHCHECK', summary: 'Tell Docker how to test whether a container is still working.', usage: 'HEALTHCHECK [OPTIONS] CMD <command>' },
  { name: 'SHELL', summary: 'Override the default shell used for shell-form instructions.', usage: 'SHELL ["executable","parameters"]' },
];

const INSTRUCTION_MAP = new Map(INSTRUCTIONS.map((doc) => [doc.name, doc]));

const BASE_IMAGES: Array<{ image: string; description: string }> = [
  { image: 'alpine', description: 'Minimal Alpine Linux image' },
  { image: 'ubuntu', description: 'Ubuntu Linux' },
  { image: 'debian', description: 'Debian Linux' },
  { image: 'busybox', description: 'Tiny BusyBox utilities' },
  { image: 'node', description: 'Node.js runtime' },
  { image: 'nginx', description: 'Nginx web server' },
  { image: 'python', description: 'Python runtime' },
  { image: 'openjdk', description: 'OpenJDK runtime' },
  { image: 'golang', description: 'Go toolchain' },
  { image: 'ruby', description: 'Ruby runtime' },
  { image: 'mcr.microsoft.com/dotnet/sdk', description: '.NET SDK' },
  { image: 'mcr.microsoft.com/dotnet/aspnet', description: 'ASP.NET Core runtime' },
  { image: 'postgres', description: 'PostgreSQL database' },
  { image: 'mysql', description: 'MySQL database' },
  { image: 'redis', description: 'Redis in-memory store' },
  { image: 'mongo', description: 'MongoDB database' },
  { image: 'mcr.microsoft.com/azure-cli', description: 'Azure CLI' },
];

const EXEC_FORM_INSTRUCTIONS = new Set(['CMD', 'ENTRYPOINT', 'RUN', 'VOLUME', 'ADD', 'COPY', 'SHELL']);

interface LogicalLine {
  text: string;
  startLine: number;
  endLine: number;
}

function logicalLines(document: vscode.TextDocument): LogicalLine[] {
  const lines: LogicalLine[] = [];
  let buffer = '';
  let startLine = -1;
  for (let line = 0; line < document.lineCount; line++) {
    const raw = document.lineAt(line).text;
    const trimmedRight = raw.replace(/\s+$/, '');
    const continues = /\\$/.test(trimmedRight);
    const piece = continues ? trimmedRight.slice(0, -1) : trimmedRight;
    if (startLine < 0) {
      if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
      startLine = line;
      buffer = piece;
    } else {
      buffer += piece.trimStart();
    }
    if (!continues) {
      lines.push({ text: buffer.trim(), startLine, endLine: line });
      buffer = '';
      startLine = -1;
    }
  }
  if (startLine >= 0 && buffer.trim()) {
    lines.push({ text: buffer.trim(), startLine, endLine: document.lineCount - 1 });
  }
  return lines;
}

function tokenAt(document: vscode.TextDocument, position: vscode.Position): { text: string; start: number; end: number; lineText: string } {
  const lineText = document.lineAt(position.line).text;
  let start = position.character;
  let end = position.character;
  while (start > 0 && !/[\s"'=]/.test(lineText[start - 1])) start--;
  while (end < lineText.length && !/[\s"'=]/.test(lineText[end])) end++;
  return { text: lineText.slice(start, end), start, end, lineText };
}

function firstWord(lineText: string): { word: string; index: number } {
  const match = /\S+/.exec(lineText);
  if (!match) return { word: '', index: 0 };
  return { word: match[0], index: match.index };
}

function stageNames(document: vscode.TextDocument): string[] {
  const stages: string[] = [];
  for (const line of logicalLines(document)) {
    const match = /^FROM\s+\S+(?:\s+AS\s+([A-Za-z0-9_.-]+))?/i.exec(line.text);
    if (match?.[1]) stages.push(match[1]);
  }
  return stages;
}

function validateDockerfile(document: vscode.TextDocument): vscode.Diagnostic[] {
  const diagnostics: vscode.Diagnostic[] = [];
  const lines = logicalLines(document);
  const stages = new Set<string>();
  const usedStages: Array<{ name: string; line: number; endLine: number }> = [];
  let hasFrom = false;
  let seenAny = false;

  for (const line of lines) {
    const { word, index } = firstWord(line.text);
    const upper = word.toUpperCase();
    const range = new vscode.Range(line.startLine, index, line.startLine, index + word.length);
    seenAny = true;
    hasFrom = hasFrom || upper === 'FROM';

    if (!INSTRUCTION_MAP.has(upper)) {
      const diagnostic = new vscode.Diagnostic(
        range,
        `Unknown Dockerfile instruction "${word}".`,
        vscode.DiagnosticSeverity.Error
      );
      diagnostic.source = 'dockerfile';
      diagnostics.push(diagnostic);
      continue;
    }

    const rest = line.text.slice(index + word.length).trim();

    if (upper === 'FROM') {
      if (!rest) {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(line.startLine, index, line.startLine, line.text.length),
          'FROM requires a base image.',
          vscode.DiagnosticSeverity.Error
        );
        diagnostic.source = 'dockerfile';
        diagnostics.push(diagnostic);
      } else {
        const parts = rest.split(/\s+/);
        const asIndex = parts.findIndex((part) => part.toUpperCase() === 'AS');
        if (asIndex >= 0) {
          const stage = parts[asIndex + 1];
          if (!stage) {
            const diagnostic = new vscode.Diagnostic(
              range,
              'Expected a stage name after AS.',
              vscode.DiagnosticSeverity.Error
            );
            diagnostic.source = 'dockerfile';
            diagnostics.push(diagnostic);
          } else if (stages.has(stage.toLowerCase())) {
            const diagnostic = new vscode.Diagnostic(
              range,
              `Duplicate build stage name "${stage}".`,
              vscode.DiagnosticSeverity.Error
            );
            diagnostic.source = 'dockerfile';
            diagnostics.push(diagnostic);
          } else {
            stages.add(stage.toLowerCase());
          }
        }
      }
    }

    if (upper === 'COPY' || upper === 'FROM') {
      const fromMatch = /--from=([^\s]+)/i.exec(rest);
      if (fromMatch && upper === 'COPY') {
        const reference = fromMatch[1];
        if (!/^\d+$/.test(reference)) {
          usedStages.push({ name: reference, line: line.startLine, endLine: line.startLine });
        }
      }
    }

    if (upper === 'EXPOSE') {
      const tokens = rest.split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        if (!/^\d+(-\d+)?(\/(tcp|udp|sctp))?$/i.test(token)) {
          const diagnostic = new vscode.Diagnostic(
            range,
            `Invalid EXPOSE port "${token}". Expected a port number with optional protocol.`,
            vscode.DiagnosticSeverity.Warning
          );
          diagnostic.source = 'dockerfile';
          diagnostics.push(diagnostic);
        }
      }
    }

    if (EXEC_FORM_INSTRUCTIONS.has(upper) && rest.startsWith('[')) {
      try {
        JSON.parse(rest);
      } catch {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(line.startLine, index, line.endLine, document.lineAt(line.endLine).text.length),
          `Invalid JSON array syntax in ${upper}. Use double quotes for each argument.`,
          vscode.DiagnosticSeverity.Error
        );
        diagnostic.source = 'dockerfile';
        diagnostics.push(diagnostic);
      }
    }
  }

  if (seenAny && !hasFrom) {
    const first = lines[0];
    const diagnostic = new vscode.Diagnostic(
      new vscode.Range(first.startLine, 0, first.startLine, document.lineAt(first.startLine).text.length),
      'A Dockerfile must begin with a FROM instruction.',
      vscode.DiagnosticSeverity.Error
    );
    diagnostic.source = 'dockerfile';
    diagnostics.push(diagnostic);
  } else if (lines.length > 0) {
    const first = lines[0];
    const { word } = firstWord(first.text);
    if (word.toUpperCase() !== 'FROM' && word.toUpperCase() !== 'ARG') {
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(first.startLine, 0, first.startLine, word.length),
        'The first instruction should be FROM (or ARG before FROM).',
        vscode.DiagnosticSeverity.Warning
      );
      diagnostic.source = 'dockerfile';
      diagnostics.push(diagnostic);
    }
  }

  for (const used of usedStages) {
    if (!stages.has(used.name.toLowerCase())) {
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(used.line, 0, used.line, document.lineAt(used.line).text.length),
        `Build stage "${used.name}" is not defined by an earlier FROM ... AS ${used.name}.`,
        vscode.DiagnosticSeverity.Warning
      );
      diagnostic.source = 'dockerfile';
      diagnostics.push(diagnostic);
    }
  }

  return diagnostics;
}

export function registerDockerfileSupport(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection('containers-dockerfile');

  const validate = (document: vscode.TextDocument) => {
    if (document.languageId !== 'dockerfile') return;
    collection.set(document.uri, validateDockerfile(document));
  };

  const completionProvider: vscode.CompletionItemProvider = {
    provideCompletionItems(document, position) {
      const lineText = document.lineAt(position.line).text;
      const before = lineText.slice(0, position.character);
      const trimmedBefore = before.trimStart();

      if (/^\s*/.test(before) && trimmedBefore === '' && position.character <= 4) {
        return INSTRUCTIONS.map((doc, index) => {
          const item = new vscode.CompletionItem(doc.name, vscode.CompletionItemKind.Keyword);
          item.detail = doc.usage;
          item.documentation = doc.summary;
          item.sortText = String(index).padStart(2, '0');
          item.insertText = doc.name;
          return item;
        });
      }

      const fromMatch = /^\s*FROM\s+([^\s]*)$/i.exec(before);
      if (fromMatch) {
        const typed = fromMatch[1];
        const tokenStart = before.length - typed.length;
        const lineRange = new vscode.Range(position.line, tokenStart, position.line, position.character);
        return BASE_IMAGES.map((base) => {
          const item = new vscode.CompletionItem(base.image, vscode.CompletionItemKind.Value);
          item.detail = base.description;
          item.documentation = `Base image ${base.image}`;
          item.range = lineRange;
          return item;
        });
      }

      const copyFromMatch = /--from=([^\s]*)$/i.exec(before);
      if (copyFromMatch) {
        const typed = copyFromMatch[1];
        const tokenStart = before.length - typed.length;
        const lineRange = new vscode.Range(position.line, tokenStart, position.line, position.character);
        return stageNames(document).map((stage) => {
          const item = new vscode.CompletionItem(stage, vscode.CompletionItemKind.Reference);
          item.detail = 'Build stage';
          item.range = lineRange;
          return item;
        });
      }

      if (/^\s*COPY\s+.*--from$/i.test(before)) {
        return stageNames(document).map((stage) => {
          const item = new vscode.CompletionItem(stage, vscode.CompletionItemKind.Reference);
          item.detail = 'Build stage';
          return item;
        });
      }

      const firstToken = /^\s*(\S+)\s+(\S*)$/.exec(before);
      if (firstToken && firstToken[1].toUpperCase() === 'FROM' && /^[A-Za-z]+$/.test(firstToken[2])) {
        const typed = firstToken[2];
        const tokenStart = before.length - typed.length;
        const lineRange = new vscode.Range(position.line, tokenStart, position.line, position.character);
        const items = BASE_IMAGES.map((base) => {
          const item = new vscode.CompletionItem(base.image, vscode.CompletionItemKind.Value);
          item.detail = base.description;
          item.range = lineRange;
          return item;
        });
        for (const stage of stageNames(document)) {
          const item = new vscode.CompletionItem(stage, vscode.CompletionItemKind.Reference);
          item.detail = 'Build stage';
          item.range = lineRange;
          items.push(item);
        }
        return items;
      }

      return [];
    },
  };

  const hoverProvider: vscode.HoverProvider = {
    provideHover(document, position) {
      const lineText = document.lineAt(position.line).text;
      const trimmed = lineText.trim();
      if (!trimmed || trimmed.startsWith('#')) return null;
      const token = tokenAt(document, position);
      const upper = token.text.toUpperCase();
      const doc = INSTRUCTION_MAP.get(upper);
      if (doc && token.start === lineText.indexOf(token.text)) {
        const contents = new vscode.MarkdownString(
          `**${doc.name}** — ${doc.summary}\n\n\`${doc.usage}\``
        );
        const range = new vscode.Range(position.line, token.start, position.line, token.end + 1);
        return new vscode.Hover(contents, range);
      }
      const base = BASE_IMAGES.find((item) => item.image === token.text);
      if (base) {
        return new vscode.Hover(new vscode.MarkdownString(`**${base.image}** — ${base.description}`));
      }
      return null;
    },
  };

  context.subscriptions.push(
    collection,
    vscode.languages.registerCompletionItemProvider(['dockerfile'], completionProvider),
    vscode.languages.registerHoverProvider(['dockerfile'], hoverProvider),
    vscode.workspace.onDidOpenTextDocument(validate),
    vscode.workspace.onDidChangeTextDocument((event) => validate(event.document)),
    vscode.workspace.onDidSaveTextDocument(validate)
  );

  for (const document of vscode.workspace.textDocuments) {
    validate(document);
  }
}
