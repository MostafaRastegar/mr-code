import { promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import * as vscode from 'vscode';
import { slugify, stripJsonComments } from './util';

export type ScaffoldLanguage = 'dotnet' | 'node' | 'python' | 'ruby' | 'go' | 'java';

export interface ScaffoldOptions {
  language: ScaffoldLanguage;
  port: number;
  includeCompose: boolean;
  includeDebug: boolean;
  projectName: string;
}

export interface ScaffoldFile {
  path: string;
  content: string;
}

const DEBUG_PORTS: Partial<Record<ScaffoldLanguage, number>> = {
  node: 9229,
  python: 5678,
};

const DOCKERIGNORE = `**/.classpath
**/.dockerignore
**/.env
**/.git
**/.gitignore
**/.project
**/.settings
**/.toolstarget
**/.vs
**/.vscode
**/*.*proj.user
**/*.dbmdl
**/*.jfm
**/bin
**/charts
**/compose*
**/Dockerfile*
**/node_modules
**/npm-debug.log
**/obj
**/secrets.dev.yaml
**/values.dev.yaml
LICENSE
README.md
`;

function dockerfileFor(language: ScaffoldLanguage, port: number, includeDebug: boolean): string {
  switch (language) {
    case 'node':
      return `FROM node:22-alpine
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm install
COPY . .
EXPOSE ${port}
CMD ["npm", "start"]
`;
    case 'python':
      return `FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt${includeDebug ? '\nRUN pip install --no-cache-dir debugpy' : ''}
COPY . .
EXPOSE ${port}
CMD ["python", "app.py"]
`;
    case 'ruby':
      return `FROM ruby:3.3-alpine
WORKDIR /app
COPY Gemfile* ./
RUN bundle install
COPY . .
EXPOSE ${port}
CMD ["bundle", "exec", "ruby", "app.rb"]
`;
    case 'go':
      return `FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/app .

FROM alpine:3.20
WORKDIR /app
COPY --from=build /out/app /app/app
EXPOSE ${port}
CMD ["/app/app"]
`;
    case 'java':
      return `FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
RUN mvn dependency:go-offline
COPY src ./src
RUN mvn package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/target/*.jar app.jar
EXPOSE ${port}
CMD ["java", "-jar", "app.jar"]
`;
    case 'dotnet':
      return `FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY *.csproj ./
RUN dotnet restore
COPY . .
RUN dotnet publish -c ${includeDebug ? 'Debug' : 'Release'} -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
WORKDIR /app
COPY --from=build /app/publish .${includeDebug ? '\nRUN apt-get update && apt-get install -y --no-install-recommends unzip procps && rm -rf /var/lib/apt/lists/*' : ''}
EXPOSE ${port}
ENV ASPNETCORE_URLS=http://+:${port}
ENTRYPOINT ["dotnet", "app.dll"]
`;
  }
}

function composeFor(options: ScaffoldOptions): string {
  const envLine =
    options.language === 'node'
      ? '      - NODE_ENV=development\n'
      : options.language === 'python'
        ? '      - PYTHONUNBUFFERED=1\n'
        : options.language === 'dotnet'
          ? '      - ASPNETCORE_ENVIRONMENT=Development\n'
          : '';
  return `services:
  ${options.projectName}:
    build:
      context: .
      dockerfile: Dockerfile
    ports:
      - "${options.port}:${options.port}"
${envLine ? `    environment:\n${envLine}` : ''}`;
}

function debugComposeFor(options: ScaffoldOptions): string {
  const service = options.projectName;
  if (options.language === 'node') {
    return `services:
  ${service}:
    command: sh -c "node --inspect=0.0.0.0:9229 server.js"
    ports:
      - "9229:9229"
    volumes:
      - .:/usr/src/app
`;
  }
  if (options.language === 'python') {
    return `services:
  ${service}:
    command: python -m debugpy --listen 0.0.0.0:5678 --wait-for-client app.py
    ports:
      - "5678:5678"
    volumes:
      - .:/app
`;
  }
  return `services:
  ${service}:
    environment:
      - ASPNETCORE_ENVIRONMENT=Development
`;
}

function launchConfigsFor(options: ScaffoldOptions): unknown[] {
  if (options.language === 'node') {
    return [
      {
        name: 'Docker: Attach to Node',
        type: 'node',
        request: 'attach',
        port: 9229,
        address: 'localhost',
        localRoot: '${workspaceFolder}',
        remoteRoot: '/usr/src/app',
        protocol: 'inspector',
        skipFiles: ['<node_internals>/**'],
      },
    ];
  }
  if (options.language === 'python') {
    return [
      {
        name: 'Docker: Attach to Python',
        type: 'debugpy',
        request: 'attach',
        connect: { host: 'localhost', port: 5678 },
        pathMappings: [{ localRoot: '${workspaceFolder}', remoteRoot: '/app' }],
        justMyCode: true,
      },
    ];
  }
  if (options.language === 'dotnet') {
    return [
      {
        name: 'Docker: Attach to .NET',
        type: 'coreclr',
        request: 'attach',
        processId: '${command:pickRemoteProcess}',
        pipeTransport: {
          pipeProgram: 'docker',
          pipeArgs: ['exec', '-i', options.projectName, 'bash'],
          debuggerPath: '/vsdbg/vsdbg',
          quoteArgs: false,
        },
        sourceFileMap: { '/src': '${workspaceFolder}' },
      },
    ];
  }
  return [];
}

function taskConfigsFor(options: ScaffoldOptions): unknown[] {
  const composeArgs = [
    'compose',
    '-f',
    'compose.yaml',
    ...(options.includeDebug ? ['-f', 'compose.debug.yaml'] : []),
  ];
  return [
    {
      label: 'Compose Up',
      type: 'shell',
      command: ['docker', ...composeArgs, 'up', '-d'].join(' '),
      problemMatcher: [],
    },
    {
      label: 'Compose Down',
      type: 'shell',
      command: ['docker', ...composeArgs, 'down'].join(' '),
      problemMatcher: [],
    },
  ];
}

export function buildScaffold(options: ScaffoldOptions): ScaffoldFile[] {
  const files: ScaffoldFile[] = [
    { path: 'Dockerfile', content: dockerfileFor(options.language, options.port, options.includeDebug) },
    { path: '.dockerignore', content: DOCKERIGNORE },
  ];
  if (options.includeCompose) {
    files.push({ path: 'compose.yaml', content: composeFor(options) });
  }
  if (options.includeDebug) {
    const hasDebug = options.language === 'node' || options.language === 'python' || options.language === 'dotnet';
    if (hasDebug) {
      if (options.includeCompose) {
        files.push({ path: 'compose.debug.yaml', content: debugComposeFor(options) });
      }
      files.push({
        path: '.vscode/launch.json',
        content: `${JSON.stringify({ version: '0.2.0', configurations: launchConfigsFor(options) }, null, 2)}\n`,
      });
      files.push({
        path: '.vscode/tasks.json',
        content: `${JSON.stringify({ version: '2.0.0', tasks: taskConfigsFor(options) }, null, 2)}\n`,
      });
    }
  }
  return files;
}

export function scaffoldOptionsFromPrompts(
  language: ScaffoldLanguage,
  port: number,
  includeCompose: boolean,
  workspaceName: string
): ScaffoldOptions {
  return {
    language,
    port: Number.isFinite(port) && port > 0 && port < 65536 ? port : defaultPort(language),
    includeCompose,
    includeDebug: language === 'node' || language === 'python' || language === 'dotnet',
    projectName: slugify(workspaceName),
  };
}

export function defaultPort(language: ScaffoldLanguage): number {
  switch (language) {
    case 'node':
      return 3000;
    case 'python':
      return 8000;
    case 'ruby':
      return 3000;
    case 'go':
      return 8080;
    case 'java':
      return 8080;
    case 'dotnet':
      return 80;
  }
}

async function mergeJsonArrayFile(
  target: string,
  existing: string | null,
  arrayKey: 'configurations' | 'tasks',
  entries: unknown[]
): Promise<string> {
  if (!existing) {
    return JSON.stringify({ version: arrayKey === 'tasks' ? '2.0.0' : '0.2.0', [arrayKey]: entries }, null, 2) + '\n';
  }
  try {
    const parsed = JSON.parse(stripJsonComments(existing)) as Record<string, unknown>;
    const current = Array.isArray(parsed[arrayKey]) ? (parsed[arrayKey] as Array<Record<string, unknown>>) : [];
    const names = new Set(current.map((item) => String(item.name ?? item.label ?? '')));
    for (const entry of entries) {
      const record = entry as Record<string, unknown>;
      const name = String(record.name ?? record.label ?? '');
      if (!name || names.has(name)) continue;
      current.push(record);
      names.add(name);
    }
    parsed[arrayKey] = current;
    if (!parsed.version) parsed.version = arrayKey === 'tasks' ? '2.0.0' : '0.2.0';
    return JSON.stringify(parsed, null, 2) + '\n';
  } catch {
    return `${existing}\n`;
  }
}

export async function writeScaffoldFiles(
  root: string,
  files: ScaffoldFile[],
  onExisting: (relativePath: string) => Promise<'overwrite' | 'skip' | 'overwriteAll' | 'cancel'>
): Promise<{ written: string[]; skipped: string[] }> {
  const written: string[] = [];
  const skipped: string[] = [];
  let overwriteAll = false;
  for (const file of files) {
    const target = join(root, file.path);
    let existing: string | null = null;
    try {
      existing = await fs.readFile(target, 'utf8');
    } catch {
      existing = null;
    }
    let content = file.content;
    if (existing !== null) {
      if (file.path.endsWith('launch.json') || file.path.endsWith('tasks.json')) {
        const candidate = JSON.parse(file.content) as Record<string, unknown>;
        const arrayKey = file.path.endsWith('launch.json') ? 'configurations' : 'tasks';
        const entries = Array.isArray(candidate[arrayKey]) ? (candidate[arrayKey] as unknown[]) : [];
        content = await mergeJsonArrayFile(target, existing, arrayKey as 'configurations' | 'tasks', entries);
        if (content === `${existing}\n`) {
          skipped.push(file.path);
          continue;
        }
      } else if (!overwriteAll) {
        const decision = await onExisting(file.path);
        if (decision === 'cancel') break;
        if (decision === 'overwriteAll') overwriteAll = true;
        if (decision === 'skip') {
          skipped.push(file.path);
          continue;
        }
      }
    }
    await fs.mkdir(dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    written.push(file.path);
  }
  return { written, skipped };
}

export function workspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}
