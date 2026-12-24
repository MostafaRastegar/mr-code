import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

const OUTPUT_CHANNEL_NAME = 'Container Tools';

interface ProcessResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface ContainerChoice extends vscode.QuickPickItem {
  id: string;
}

interface DebugRuntime extends vscode.QuickPickItem {
  runtime: 'node' | 'python' | 'dotnet';
}

function dockerPath(): string {
  const configured = vscode.workspace.getConfiguration('containerTools').get<string>('dockerPath', 'docker');
  return (configured || 'docker').trim();
}

function composeCommand(): string[] {
  const configured = vscode.workspace
    .getConfiguration('containerTools')
    .get<string>('composeCommand', 'docker compose');
  const parts = (configured || 'docker compose').trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts : ['docker', 'compose'];
}

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function firstLine(value: string): string {
  return value.trim().split(/\r?\n/)[0] || '';
}

function quoteForDisplay(value: string): string {
  return /\s/.test(value) ? `"${value}"` : value;
}

function isDaemonUnavailable(output: string): boolean {
  const lowered = output.toLowerCase();
  return (
    lowered.includes('failed to connect to the docker api') ||
    lowered.includes('cannot connect to the docker daemon') ||
    lowered.includes('is the docker daemon running') ||
    lowered.includes('dial unix /var/run/docker.sock') ||
    lowered.includes('open //./pipe/docker_engine') ||
    lowered.includes('docker daemon is not running')
  );
}

function runProcess(
  command: string,
  args: string[],
  output: vscode.OutputChannel,
  cwd?: string,
  log = true
): Promise<ProcessResult> {
  if (log) {
    output.appendLine(`> ${quoteForDisplay(command)} ${args.map(quoteForDisplay).join(' ')}`);
  }

  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';

    const finish = (result: ProcessResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, { cwd, shell: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (log) output.appendLine(`Failed to start ${command}: ${message}`);
      finish({ code: -1, stdout, stderr: message });
      return;
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      if (log) output.append(text);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      if (log) output.append(text);
    });

    child.on('error', (error) => {
      if (log) output.appendLine(`Process error: ${error.message}`);
      finish({ code: -1, stdout, stderr: error.message });
    });

    child.on('close', (code) => {
      const exitCode = code ?? -1;
      if (log) output.appendLine(`Process exited with code ${exitCode}`);
      finish({ code: exitCode, stdout, stderr });
    });
  });
}

function runDocker(
  args: string[],
  output: vscode.OutputChannel,
  cwd?: string,
  log = true
): Promise<ProcessResult> {
  return runProcess(dockerPath(), args, output, cwd, log);
}

function reportFailure(output: vscode.OutputChannel, action: string, result: ProcessResult) {
  output.show(true);
  const combined = `${result.stderr}\n${result.stdout}`;
  if (isDaemonUnavailable(combined)) {
    const message = 'Docker daemon is not running or not reachable. Start Docker and try again.';
    output.appendLine(`Container Tools: ${message}`);
    vscode.window.showErrorMessage(`Container Tools: ${message}`);
    return;
  }
  const detail = firstLine(result.stderr) || firstLine(result.stdout) || `exit code ${result.code}`;
  vscode.window.showErrorMessage(`${action} failed: ${detail}`);
}

async function updateDockerStatus(
  statusBar: vscode.StatusBarItem,
  output: vscode.OutputChannel
): Promise<void> {
  const result = await runDocker(['info', '--format', '{{.ServerVersion}}'], output, undefined, false);
  if (result.code === 0) {
    const version = firstLine(result.stdout);
    statusBar.text = '$(package) Docker';
    statusBar.tooltip = version ? `Docker daemon ${version}` : 'Docker is ready';
    return;
  }

  const combined = `${result.stderr}\n${result.stdout}`;
  if (isDaemonUnavailable(combined)) {
    statusBar.text = '$(package) Docker: stopped';
    statusBar.tooltip = 'Docker daemon is not running. Start Docker and try again.';
    return;
  }

  statusBar.text = '$(package) Docker: unavailable';
  statusBar.tooltip = firstLine(result.stderr) || 'Docker CLI not found';
}

async function queryContainerChoices(
  output: vscode.OutputChannel,
  all: boolean
): Promise<ContainerChoice[]> {
  const args = all
    ? ['ps', '-a', '--format', '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}']
    : ['ps', '--format', '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}'];

  const result = await runDocker(args, output);
  if (result.code !== 0) {
    reportFailure(output, 'Listing containers', result);
    return [];
  }

  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id = '', name = id, image = '', status = ''] = line.split('\t');
      return {
        label: name,
        description: id.slice(0, 12),
        detail: `${image} - ${status}`,
        id,
      };
    });
}

async function buildImage(output: vscode.OutputChannel) {
  const root = workspaceRoot();
  if (!root) {
    vscode.window.showErrorMessage('Container Tools: open a folder before building an image.');
    return;
  }

  const tag = await vscode.window.showInputBox({
    prompt: 'Image tag',
    value: 'my-app:latest',
    placeHolder: 'name:tag',
  });
  if (!tag) return;

  output.show(true);
  const result = await runDocker(['build', '-t', tag.trim(), '.'], output, root);
  if (result.code === 0) {
    vscode.window.showInformationMessage(`Built container image ${tag.trim()}`);
  } else {
    reportFailure(output, 'Building image', result);
  }
}

async function runContainer(output: vscode.OutputChannel) {
  const image = await vscode.window.showInputBox({
    prompt: 'Image to run',
    value: 'my-app:latest',
    placeHolder: 'name:tag',
  });
  if (!image) return;

  const name = await vscode.window.showInputBox({
    prompt: 'Container name (optional)',
    placeHolder: 'my-container',
  });
  if (name === undefined) return;

  const ports = await vscode.window.showInputBox({
    prompt: 'Port mapping (optional)',
    placeHolder: '8080:80',
  });
  if (ports === undefined) return;

  const args = ['run', '-d'];
  if (name.trim()) args.push('--name', name.trim());
  if (ports.trim()) args.push('-p', ports.trim());
  args.push(image.trim());

  output.show(true);
  const result = await runContainerProcess(args, output);
  if (result.code === 0) {
    const containerId = firstLine(result.stdout).slice(0, 12);
    vscode.window.showInformationMessage(
      containerId ? `Started container ${containerId}` : `Started container from ${image.trim()}`
    );
  } else {
    reportFailure(output, 'Running container', result);
  }
}

function runContainerProcess(args: string[], output: vscode.OutputChannel): Promise<ProcessResult> {
  return runDocker(args, output, workspaceRoot());
}

async function listContainers(output: vscode.OutputChannel) {
  output.show(true);
  const result = await runDocker(
    ['ps', '-a', '--format', 'table {{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'],
    output
  );
  if (result.code !== 0) reportFailure(output, 'Listing containers', result);
}

async function listImages(output: vscode.OutputChannel) {
  output.show(true);
  const result = await runDocker(
    ['images', '--format', 'table {{.Repository}}\t{{.Tag}}\t{{.ID}}\t{{.Size}}'],
    output
  );
  if (result.code !== 0) reportFailure(output, 'Listing images', result);
}

async function stopContainer(output: vscode.OutputChannel) {
  const choices = await queryContainerChoices(output, false);
  if (choices.length === 0) {
    vscode.window.showInformationMessage('Container Tools: no running containers found.');
    return;
  }

  const picked = await vscode.window.showQuickPick(choices, {
    placeHolder: 'Select a container to stop',
  });
  if (!picked) return;

  const result = await runDocker(['stop', picked.id], output);
  if (result.code === 0) {
    vscode.window.showInformationMessage(`Stopped container ${picked.label}`);
  } else {
    reportFailure(output, 'Stopping container', result);
  }
}

async function containerLogs(output: vscode.OutputChannel) {
  const choices = await queryContainerChoices(output, true);
  if (choices.length === 0) {
    vscode.window.showInformationMessage('Container Tools: no containers found.');
    return;
  }

  const picked = await vscode.window.showQuickPick(choices, {
    placeHolder: 'Select a container to view logs',
  });
  if (!picked) return;

  output.show(true);
  const result = await runDocker(['logs', '--tail', '200', picked.id], output);
  if (result.code !== 0) reportFailure(output, 'Reading container logs', result);
}

async function compose(output: vscode.OutputChannel, action: 'up' | 'down') {
  const root = workspaceRoot();
  if (!root) {
    vscode.window.showErrorMessage(`Container Tools: open a folder before running compose ${action}.`);
    return;
  }

  const [command, ...prefixArgs] = composeCommand();
  const args = action === 'up' ? [...prefixArgs, 'up', '-d'] : [...prefixArgs, 'down'];

  output.show(true);
  const result = await runProcess(command, args, output, root);
  if (result.code === 0) {
    vscode.window.showInformationMessage(`Compose ${action} completed`);
  } else {
    reportFailure(output, `Compose ${action}`, result);
  }
}

function debugConfiguration(runtime: DebugRuntime['runtime'], workspaceFolder: string): Record<string, unknown> {
  if (runtime === 'python') {
    return {
      name: 'Docker: Attach to Python',
      type: 'python',
      request: 'attach',
      connect: { host: 'localhost', port: 5678 },
      pathMappings: [{ localRoot: workspaceFolder, remoteRoot: '/app' }],
    };
  }

  if (runtime === 'dotnet') {
    return {
      name: 'Docker: Attach to .NET',
      type: 'coreclr',
      request: 'attach',
      processId: '${command:pickRemoteProcess}',
      pipeTransport: {
        pipeProgram: dockerPath(),
        pipeArgs: ['exec', '-i', 'my-container'],
        debuggerPath: '/vsdbg/vsdbg',
        quoteArgs: false,
      },
    };
  }

  return {
    name: 'Docker: Attach to Node',
    type: 'node',
    request: 'attach',
    port: 9229,
    remoteRoot: '/usr/src/app',
    localRoot: workspaceFolder,
  };
}

async function debugInContainer(output: vscode.OutputChannel) {
  const root = workspaceRoot();
  if (!root) {
    vscode.window.showErrorMessage('Container Tools: open a folder before configuring container debugging.');
    return;
  }

  const runtime = await vscode.window.showQuickPick<DebugRuntime>(
    [
      {
        label: 'Node.js',
        description: 'Attach to a Node.js process in a container',
        runtime: 'node',
      },
      {
        label: 'Python',
        description: 'Attach to a Python process in a container',
        runtime: 'python',
      },
      {
        label: '.NET',
        description: 'Attach to a .NET process in a container',
        runtime: 'dotnet',
      },
    ],
    { placeHolder: 'Select the runtime to debug inside a container' }
  );
  if (!runtime) return;

  const vscodeDir = path.join(root, '.vscode');
  const launchPath = path.join(vscodeDir, 'launch.json');
  const config = debugConfiguration(runtime.runtime, '${workspaceFolder}');

  let launch: { version: string; configurations: Record<string, unknown>[] } = {
    version: '0.2.0',
    configurations: [],
  };

  try {
    const existing = await fs.readFile(launchPath, 'utf8');
    const parsed = JSON.parse(existing) as { version?: string; configurations?: unknown[] };
    launch = {
      version: parsed.version || '0.2.0',
      configurations: Array.isArray(parsed.configurations)
        ? (parsed.configurations as Record<string, unknown>[])
        : [],
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      output.appendLine(`Failed to read ${launchPath}: ${String(error)}`);
      vscode.window.showErrorMessage(
        'Container Tools: existing .vscode/launch.json could not be parsed; it was left unchanged.'
      );
      return;
    }
  }

  const name = String(config.name);
  const index = launch.configurations.findIndex((item) => item.name === name);
  if (index >= 0) {
    launch.configurations[index] = config;
  } else {
    launch.configurations.push(config);
  }

  await fs.mkdir(vscodeDir, { recursive: true });
  await fs.writeFile(launchPath, `${JSON.stringify(launch, null, 2)}\n`, 'utf8');
  vscode.window.showInformationMessage(
    `Added "${name}" to .vscode/launch.json`
  );
}

export function activate(context: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusBar.command = 'containerTools.listContainers';
  statusBar.text = '$(package) Docker';
  statusBar.tooltip = 'Container Tools';
  statusBar.show();

  void updateDockerStatus(statusBar, output).catch(() => {});

  const commands: Array<[string, () => void | Promise<void>]> = [
    ['containerTools.buildImage', () => buildImage(output)],
    ['containerTools.runContainer', () => runContainer(output)],
    ['containerTools.listContainers', () => listContainers(output)],
    ['containerTools.listImages', () => listImages(output)],
    ['containerTools.stopContainer', () => stopContainer(output)],
    ['containerTools.containerLogs', () => containerLogs(output)],
    ['containerTools.composeUp', () => compose(output, 'up')],
    ['containerTools.composeDown', () => compose(output, 'down')],
    ['containerTools.debugInContainer', () => debugInContainer(output)],
  ];

  for (const [id, handler] of commands) {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  }

  context.subscriptions.push(output, statusBar);
}

export function deactivate() {}
