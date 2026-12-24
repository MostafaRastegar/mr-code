import { basename, dirname, join } from 'node:path';
import * as vscode from 'vscode';
import type { ContainerController } from './actions';
import type { ContainerInfo, ImageInfo, NetworkInfo, VolumeInfo } from './docker/resources';
import {
  buildScaffold,
  defaultPort,
  scaffoldOptionsFromPrompts,
  workspaceRoot,
  writeScaffoldFiles,
  type ScaffoldLanguage,
} from './scaffold';
import { errorMessage, slugify } from './util';

interface ComposeTarget {
  name: string;
  configFiles: string[];
}

const LANGUAGES: Array<{ label: string; description: string; language: ScaffoldLanguage }> = [
  { label: 'Node.js', description: 'node', language: 'node' },
  { label: 'Python', description: 'python', language: 'python' },
  { label: 'C# (.NET)', description: 'dotnet', language: 'dotnet' },
  { label: 'Ruby', description: 'ruby', language: 'ruby' },
  { label: 'Go', description: 'go', language: 'go' },
  { label: 'Java', description: 'java', language: 'java' },
];

async function pickContainer(
  controller: ContainerController,
  options: { runningOnly?: boolean } = {}
): Promise<ContainerInfo | undefined> {
  const snapshot = await controller.getSnapshot();
  if (snapshot.containers.length === 0) {
    vscode.window.showInformationMessage('No containers found.');
    return undefined;
  }
  const items = snapshot.containers
    .filter((container) => !options.runningOnly || container.state === 'running')
    .map((container) => ({
      label: container.name || container.shortId,
      description: `${container.image} • ${container.state}`,
      detail: `${container.project ? `${container.project} / ` : ''}${container.status}`,
      container,
    }));
  if (items.length === 0) {
    vscode.window.showInformationMessage('No matching containers found.');
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select a container' });
  return picked?.container;
}

async function pickImage(controller: ContainerController): Promise<ImageInfo | undefined> {
  const snapshot = await controller.getSnapshot();
  if (snapshot.images.length === 0) {
    vscode.window.showInformationMessage('No images found.');
    return undefined;
  }
  const items = snapshot.images.map((image) => ({
    label: image.repository === '<none>' || !image.repository ? image.shortId : image.reference,
    description: image.size,
    detail: image.createdSince,
    image,
  }));
  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select an image' });
  return picked?.image;
}

async function pickVolume(controller: ContainerController): Promise<VolumeInfo | undefined> {
  const snapshot = await controller.getSnapshot();
  if (snapshot.volumes.length === 0) {
    vscode.window.showInformationMessage('No volumes found.');
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(
    snapshot.volumes.map((volume) => ({
      label: volume.name,
      description: volume.driver,
      detail: volume.mountpoint,
      volume,
    })),
    { placeHolder: 'Select a volume' }
  );
  return picked?.volume;
}

async function pickNetwork(controller: ContainerController): Promise<NetworkInfo | undefined> {
  const snapshot = await controller.getSnapshot();
  if (snapshot.networks.length === 0) {
    vscode.window.showInformationMessage('No networks found.');
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(
    snapshot.networks.map((network) => ({
      label: network.name,
      description: `${network.driver} • ${network.scope}`,
      detail: network.shortId,
      network,
    })),
    { placeHolder: 'Select a network' }
  );
  return picked?.network;
}

async function pickComposeTarget(controller: ContainerController): Promise<ComposeTarget | undefined> {
  const snapshot = await controller.getSnapshot();
  const targets = new Map<string, ComposeTarget>();
  for (const group of snapshot.compose) {
    targets.set(`${group.name}|${group.configFiles.join(',')}`, {
      name: group.name,
      configFiles: group.configFiles,
    });
  }
  const root = workspaceRoot();
  const files = await vscode.workspace.findFiles(
    '**/{compose,docker-compose}*.{yml,yaml}',
    '**/node_modules/**',
    100
  );
  for (const file of files) {
    const fsPath = file.fsPath;
    const parentName = basename(dirname(fsPath));
    const projectName = slugify(parentName);
    const existing = snapshot.compose.find((group) => group.name === projectName);
    if (existing) {
      targets.set(`${existing.name}|${existing.configFiles.join(',')}`, {
        name: existing.name,
        configFiles: existing.configFiles.length ? existing.configFiles : [fsPath],
      });
    } else {
      targets.set(`${projectName}|${fsPath}`, { name: projectName, configFiles: [fsPath] });
    }
  }
  if (targets.size === 0) {
    vscode.window.showInformationMessage('No Compose projects or compose.yaml files were found in the workspace.');
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(
    [...targets.values()].map((target) => ({
      label: target.name,
      description: target.configFiles.map((file) => basename(file)).join(', ') || 'compose project',
      detail: target.configFiles.join(', ') || root || '',
      target,
    })),
    { placeHolder: 'Select a Compose project' }
  );
  return picked?.target;
}

async function inputBox(
  prompt: string,
  value = '',
  placeHolder?: string
): Promise<string | undefined> {
  return vscode.window.showInputBox({ prompt, value, placeHolder });
}

async function confirm(message: string, actionLabel = 'Confirm'): Promise<boolean> {
  const result = await vscode.window.showWarningMessage(message, actionLabel);
  return result === actionLabel;
}

function parsePortsSpec(spec: string): Array<{ host: number; container: number; protocol: string }> {
  const ports: Array<{ host: number; container: number; protocol: string }> = [];
  for (const part of spec.split(',').map((item) => item.trim()).filter(Boolean)) {
    const match = /^(\d+)(?::(\d+))?(?:\/(tcp|udp))?$/i.exec(part);
    if (!match) continue;
    const host = Number(match[1]);
    const container = match[2] ? Number(match[2]) : host;
    ports.push({ host, container, protocol: (match[3] || 'tcp').toLowerCase() });
  }
  return ports;
}

function parseServiceNamesFromCompose(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const services: string[] = [];
  let inServices = false;
  for (const line of lines) {
    if (/^\s*#/.test(line) || !line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      inServices = /^services\s*:/.test(line.trim());
      continue;
    }
    if (inServices && indent === 2) {
      const match = /^([A-Za-z0-9_.-]+)\s*:/.exec(line.trim());
      if (match) services.push(match[1]);
    }
  }
  return services;
}

export async function addDockerFiles(controller: ContainerController): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    vscode.window.showErrorMessage('Open a workspace folder before adding Docker files.');
    return;
  }
  const languagePick = await vscode.window.showQuickPick(LANGUAGES, {
    placeHolder: 'Select the application platform',
  });
  if (!languagePick) return;
  const portInput = await vscode.window.showInputBox({
    prompt: 'Which port does your application listen on?',
    value: String(defaultPort(languagePick.language)),
    validateInput: (value) => {
      const port = Number(value);
      return Number.isInteger(port) && port > 0 && port < 65536 ? undefined : 'Enter a port between 1 and 65535';
    },
  });
  if (portInput === undefined) return;
  const port = Number(portInput) || defaultPort(languagePick.language);
  const composePick = await vscode.window.showQuickPick(
    [
      { label: 'Yes', description: 'Also generate compose.yaml' },
      { label: 'No', description: 'Dockerfile and .dockerignore only' },
    ],
    { placeHolder: 'Add Docker Compose files?' }
  );
  if (!composePick) return;
  const includeCompose = composePick.label === 'Yes';
  const options = scaffoldOptionsFromPrompts(languagePick.language, port, includeCompose, basename(root));
  const files = buildScaffold(options);
  const { written, skipped } = await writeScaffoldFiles(root, files, async (relativePath) => {
    const choice = await vscode.window.showQuickPick(
      ['Overwrite', 'Overwrite All', 'Skip', 'Cancel'],
      { placeHolder: `${relativePath} already exists. What would you like to do?` }
    );
    if (choice === 'Overwrite All') return 'overwriteAll';
    if (choice === 'Overwrite') return 'overwrite';
    if (choice === 'Skip') return 'skip';
    return 'cancel';
  });
  if (written.length > 0) {
    const message = `Created ${written.join(', ')}.`;
    const action = await vscode.window.showInformationMessage(
      message,
      ...(includeCompose || options.includeDebug ? ['Open compose.yaml', 'Open Dockerfile'] : ['Open Dockerfile'])
    );
    if (action === 'Open Dockerfile') {
      const doc = await vscode.workspace.openTextDocument(join(root, 'Dockerfile'));
      await vscode.window.showTextDocument(doc);
    } else if (action === 'Open compose.yaml') {
      const target = includeCompose ? join(root, 'compose.yaml') : join(root, 'Dockerfile');
      const doc = await vscode.workspace.openTextDocument(target);
      await vscode.window.showTextDocument(doc);
    }
  } else if (skipped.length > 0) {
    vscode.window.showInformationMessage('No files were written (existing files were skipped).');
  }
}

export function registerCommands(
  controller: ContainerController,
  context: vscode.ExtensionContext
): void {
  const register = (id: string, handler: (...args: any[]) => unknown) => {
    context.subscriptions.push(
      vscode.commands.registerCommand(id, async (...args: any[]) => {
        try {
          await handler(...args);
        } catch (error) {
          const message = errorMessage(error);
          controller.hooks.onToast?.('error', message);
          vscode.window.showErrorMessage(message);
        }
      })
    );
  };

  register('containers.addDockerFiles', () => addDockerFiles(controller));
  register('containers.refresh', () => controller.requestRefresh());

  register('containers.prune', async () => {
    const pick = await vscode.window.showQuickPick(
      [
        { label: 'System', description: 'Stopped containers, unused networks, dangling images and build cache', scope: 'system' as const },
        { label: 'Containers', description: 'All stopped containers', scope: 'container' as const },
        { label: 'Images', description: 'All images not used by a container', scope: 'image' as const },
        { label: 'Volumes', description: 'All unused volumes', scope: 'volume' as const },
        { label: 'Networks', description: 'All unused networks', scope: 'network' as const },
      ],
      { placeHolder: 'What would you like to prune?' }
    );
    if (!pick) return;
    const extra: { all?: boolean; volumes?: boolean } = {};
    if (pick.scope === 'image') extra.all = true;
    if (pick.scope === 'system') {
      const withVolumes = await vscode.window.showQuickPick(
        [
          { label: 'No', description: 'Keep unused volumes' },
          { label: 'Yes', description: 'Also prune unused volumes' },
        ],
        { placeHolder: 'Also prune volumes?' }
      );
      if (!withVolumes) return;
      extra.volumes = withVolumes.label === 'Yes';
    }
    if (!(await confirm(`Prune ${pick.label.toLowerCase()}? This cannot be undone.`, 'Prune'))) return;
    await controller.prune(pick.scope, extra);
  });

  register('containers.pruneContainers', async () => {
    if (await confirm('Remove all stopped containers?', 'Prune')) await controller.prune('container');
  });
  register('containers.pruneImages', async () => {
    if (await confirm('Remove all images not used by any container?', 'Prune')) {
      await controller.prune('image', { all: true });
    }
  });
  register('containers.pruneVolumes', async () => {
    if (await confirm('Remove all unused volumes? This cannot be undone.', 'Prune')) {
      await controller.prune('volume');
    }
  });
  register('containers.pruneNetworks', async () => {
    if (await confirm('Remove all unused networks?', 'Prune')) await controller.prune('network');
  });

  register('containers.startContainer', async () => {
    const container = await pickContainer(controller);
    if (container) await controller.containerAction(container.id, 'start', container.name);
  });
  register('containers.stopContainer', async () => {
    const container = await pickContainer(controller);
    if (container) await controller.containerAction(container.id, 'stop', container.name);
  });
  register('containers.restartContainer', async () => {
    const container = await pickContainer(controller);
    if (container) await controller.containerAction(container.id, 'restart', container.name);
  });
  register('containers.removeContainer', async () => {
    const container = await pickContainer(controller);
    if (!container) return;
    if (await confirm(`Remove container "${container.name}"?`, 'Remove')) {
      await controller.containerAction(container.id, 'remove', container.name);
    }
  });
  register('containers.inspectContainer', async () => {
    const container = await pickContainer(controller);
    if (container) await controller.inspect('container', container.id, container.name);
  });
  register('containers.viewContainerLogs', async () => {
    const container = await pickContainer(controller);
    if (container) controller.openLogsForContainer(container.id, container.name);
  });
  register('containers.execInContainer', async () => {
    const container = await pickContainer(controller, { runningOnly: true });
    if (container) await controller.execShell(container);
  });

  const openPortCommand = (mode: 'external' | 'integrated') => async () => {
    const container = await pickContainer(controller);
    if (!container) return;
    if (container.ports.length > 0) {
      const ports = [...new Set(container.ports.map((port) => port.host))];
      if (ports.length === 1) {
        controller.openPort(ports[0], mode);
        return;
      }
      const picked = await vscode.window.showQuickPick(
        ports.map((port) => ({
          label: `localhost:${port}`,
          description: container.ports.find((item) => item.host === port)?.container
            ? `container port ${container.ports.find((item) => item.host === port)?.container}`
            : '',
        })),
        { placeHolder: 'Select a published port' }
      );
      if (!picked) return;
      controller.openPort(Number(picked.label.split(':')[1]), mode);
      return;
    }
    const manual = await vscode.window.showInputBox({
      prompt: 'Port number to open',
      validateInput: (value) => (/^\d+$/.test(value) ? undefined : 'Enter a port number'),
    });
    if (manual) controller.openPort(Number(manual), mode);
  };
  register('containers.openPortExternal', openPortCommand('external'));
  register('containers.openPortIntegrated', openPortCommand('integrated'));

  register('containers.runContainer', async () => {
    const snapshot = await controller.getSnapshot();
    let image = '';
    const imagePick = await vscode.window.showQuickPick(
      [
        ...snapshot.images.slice(0, 50).map((item) => ({ label: item.reference, description: item.size })),
        { label: '$(edit) Enter image name...', description: 'Type an image reference' },
      ],
      { placeHolder: 'Select or enter an image to run' }
    );
    if (!imagePick) return;
    if (imagePick.label.startsWith('$(edit)')) {
      const typed = await inputBox('Image reference (for example nginx:alpine)', 'nginx:alpine');
      if (!typed) return;
      image = typed.trim();
    } else {
      image = imagePick.label;
    }
    const name = await vscode.window.showInputBox({
      prompt: 'Container name (optional)',
      placeHolder: 'Leave empty for a generated name',
    });
    if (name === undefined) return;
    const portsInput = await vscode.window.showInputBox({
      prompt: 'Port mappings (host:container or container, comma separated)',
      placeHolder: '8080:80',
    });
    if (portsInput === undefined) return;
    const envInput = await vscode.window.showInputBox({
      prompt: 'Environment variables as KEY=VALUE, comma separated (optional)',
      placeHolder: 'NODE_ENV=development,DEBUG=1',
    });
    if (envInput === undefined) return;
    const commandInput = await vscode.window.showInputBox({
      prompt: 'Command override (optional, space separated)',
    });
    if (commandInput === undefined) return;
    await controller.runContainer({
      image,
      name: name.trim() || undefined,
      ports: portsInput ? parsePortsSpec(portsInput) : [],
      env: envInput ? envInput.split(',').map((item) => item.trim()).filter(Boolean) : [],
      command: commandInput ? commandInput.split(/\s+/).filter(Boolean) : [],
    });
  });

  register('containers.pullImage', async () => {
    const ref = await inputBox('Image to pull (repository:tag)', '');
    if (ref && ref.trim()) await controller.pull(ref.trim());
  });
  register('containers.pushImage', async () => {
    const image = await pickImage(controller);
    if (image) await controller.push(image.reference);
  });
  register('containers.removeImage', async () => {
    const image = await pickImage(controller);
    if (!image) return;
    if (await confirm(`Remove image ${image.reference}?`, 'Remove')) {
      await controller.removeImage(image.reference, true);
    }
  });
  register('containers.tagImage', async () => {
    const image = await pickImage(controller);
    if (!image) return;
    const target = await inputBox('New tag (repository:tag)', image.reference);
    if (target && target.trim() && target.trim() !== image.reference) {
      await controller.tag(image.reference, target.trim());
    }
  });
  register('containers.buildImage', async () => {
    const root = workspaceRoot();
    if (!root) {
      vscode.window.showErrorMessage('Open a workspace folder before building an image.');
      return;
    }
    const tag = await inputBox('Image tag (name:tag)', `${slugify(basename(root))}:latest`);
    if (!tag) return;
    const dockerfile = await inputBox('Dockerfile path (relative to workspace)', 'Dockerfile');
    if (dockerfile === undefined) return;
    const buildContext = await inputBox('Build context directory', root);
    if (buildContext === undefined) return;
    await controller.build({
      tag: tag.trim(),
      dockerfile: dockerfile.trim() || undefined,
      context: buildContext.trim() || root,
    });
  });
  register('containers.inspectImage', async () => {
    const image = await pickImage(controller);
    if (image) await controller.inspect('image', image.id, image.reference);
  });

  register('containers.createVolume', async () => {
    const name = await inputBox('Volume name', '');
    if (!name || !name.trim()) return;
    const driver = await inputBox('Volume driver (optional)', 'local');
    if (driver === undefined) return;
    await controller.lnVolumeCreate(name.trim(), driver.trim() || undefined);
  });
  register('containers.removeVolume', async () => {
    const volume = await pickVolume(controller);
    if (!volume) return;
    if (await confirm(`Remove volume "${volume.name}"? Data in the volume will be lost.`, 'Remove')) {
      await controller.lnVolumeRemove(volume.name);
    }
  });
  register('containers.inspectVolume', async () => {
    const volume = await pickVolume(controller);
    if (volume) await controller.inspect('volume', volume.name, volume.name);
  });

  register('containers.createNetwork', async () => {
    const name = await inputBox('Network name', '');
    if (!name || !name.trim()) return;
    const driver = await vscode.window.showQuickPick(['bridge', 'host', 'overlay', 'macvlan', 'none'], {
      placeHolder: 'Network driver',
    });
    if (!driver) return;
    await controller.networkCreate(name.trim(), driver);
  });
  register('containers.removeNetwork', async () => {
    const network = await pickNetwork(controller);
    if (!network) return;
    if (await confirm(`Remove network "${network.name}"?`, 'Remove')) {
      await controller.networkRemove(network.name);
    }
  });
  register('containers.inspectNetwork', async () => {
    const network = await pickNetwork(controller);
    if (network) await controller.inspect('network', network.id, network.name);
  });

  register('containers.composeUp', async () => {
    const target = await pickComposeTarget(controller);
    if (target) await controller.composeAction(target.name, target.configFiles, 'up');
  });
  register('containers.composeUpSelectServices', async () => {
    const target = await pickComposeTarget(controller);
    if (!target) return;
    let services: string[] = [];
    try {
      services = await controller.composeServices(target.configFiles);
    } catch {
      services = [];
    }
    if (services.length === 0 && target.configFiles.length > 0) {
      try {
        const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(target.configFiles[0]));
        services = parseServiceNamesFromCompose(Buffer.from(bytes).toString('utf8'));
      } catch {
        services = [];
      }
    }
    if (services.length === 0) {
      vscode.window.showWarningMessage('No services were found in the selected Compose file.');
      return;
    }
    const picked = await vscode.window.showQuickPick(
      services.map((service) => ({ label: service })),
      { canPickMany: true, placeHolder: 'Select services to start' }
    );
    if (!picked || picked.length === 0) return;
    await controller.composeAction(target.name, target.configFiles, 'up', picked.map((item) => item.label));
  });

  const composeSimple = (action: 'down' | 'start' | 'stop' | 'restart' | 'logs' | 'ps') => async () => {
    const target = await pickComposeTarget(controller);
    if (!target) return;
    if (action === 'down') {
      const extra = await vscode.window.showQuickPick(
        [
          { label: 'No', description: 'Keep volumes and images' },
          { label: 'Yes', description: 'Remove volumes and images (down --volumes --rmi all)' },
        ],
        { placeHolder: 'Remove volumes and images too?' }
      );
      if (!extra) return;
      if (!(await confirm(`Stop and remove Compose project "${target.name}"?`, 'Compose Down'))) return;
      if (extra.label === 'Yes') {
        const args = ['-p', target.name];
        for (const file of target.configFiles) args.push('-f', file);
        args.push('down', '--volumes', '--rmi', 'all', '--remove-orphans');
        try {
          const { execCompose } = await import('./docker/client');
          const output = await execCompose(args, { timeout: 180000 });
          controller.hooks.onToast?.('success', `Compose down completed for ${target.name}.`);
          if (output) controller.hooks.onToast?.('info', output.trim());
          controller.requestRefresh();
        } catch (error) {
          vscode.window.showErrorMessage(`Compose down failed: ${errorMessage(error)}`);
        }
        return;
      }
    }
    await controller.composeAction(target.name, target.configFiles, action);
  };
  register('containers.composeDown', composeSimple('down'));
  register('containers.composeStart', composeSimple('start'));
  register('containers.composeStop', composeSimple('stop'));
  register('containers.composeRestart', composeSimple('restart'));
  register('containers.composeLogs', composeSimple('logs'));
  register('containers.composePs', composeSimple('ps'));

  register('containers.registryLogin', async () => {
    const snapshot = await controller.getSnapshot();
    const registries = snapshot.registries;
    const picked = await vscode.window.showQuickPick(
      [
        ...registries.map((registry) => ({
          label: registry.name,
          description: registry.url,
          registry,
        })),
        { label: '$(edit) Other registry...', description: 'Enter a registry host name', registry: undefined },
      ],
      { placeHolder: 'Select a registry to log in to' }
    );
    if (!picked) return;
    if (!picked.registry) {
      const custom = await inputBox('Registry host (for example ghcr.io or registry.example.com)', '');
      if (!custom || !custom.trim()) return;
      const provider = custom.trim().endsWith('.azurecr.io') ? 'acr' : 'generic';
      if (provider === 'acr') {
        await controller.login(custom.trim(), 'acr', '', '');
      } else {
        const username = await inputBox('Username', '');
        if (!username) return;
        const password = await vscode.window.showInputBox({ prompt: 'Password or access token', password: true });
        if (password === undefined) return;
        await controller.login(custom.trim(), 'generic', username, password);
      }
      return;
    }
    const registry = picked.registry;
    if (registry.provider === 'acr') {
      await controller.login(registry.id, 'acr', '', '');
      return;
    }
    const username = await inputBox(`Username for ${registry.name}`, '');
    if (!username) return;
    const password = await vscode.window.showInputBox({
      prompt: `Password or access token for ${registry.name}`,
      password: true,
    });
    if (password === undefined) return;
    await controller.login(registry.id, registry.provider, username, password);
  });

  register('containers.registryLogout', async () => {
    const snapshot = await controller.getSnapshot();
    const picked = await vscode.window.showQuickPick(
      snapshot.registries
        .filter((registry) => registry.provider !== 'dockerhub')
        .map((registry) => ({ label: registry.name, description: registry.id, id: registry.id })),
      { placeHolder: 'Select a registry to log out of' }
    );
    if (picked) await controller.logout(picked.id);
  });

  register('containers.registrySearch', async () => {
    const query = await inputBox('Search Docker Hub', '');
    if (!query || !query.trim()) return;
    const results = await controller.searchHub(query.trim());
    if (results.length === 0) {
      vscode.window.showInformationMessage(`No Docker Hub results for "${query}".`);
      return;
    }
    const picked = await vscode.window.showQuickPick(
      results.map((result) => ({
        label: result.repoName,
        description: `${result.official ? 'Official • ' : ''}★ ${result.stars} • ${result.pulls} pulls`,
        detail: result.description,
        result,
      })),
      { placeHolder: `Docker Hub results for "${query}"` }
    );
    if (!picked) return;
    const action = await vscode.window.showQuickPick(
      [
        { label: 'View tags', action: 'tags' as const },
        { label: 'Pull latest', action: 'pull' as const },
      ],
      { placeHolder: `What would you like to do with ${picked.result.repoName}?` }
    );
    if (!action) return;
    if (action.action === 'pull') {
      await controller.pull(`${picked.result.repoName}:latest`);
      return;
    }
    const tags = await controller.hubTags(picked.result.repoName);
    if (tags.length === 0) {
      vscode.window.showInformationMessage('No tags found.');
      return;
    }
    const tagPick = await vscode.window.showQuickPick(
      tags.map((tag) => ({ label: tag.name, description: tag.size ? `${tag.size} bytes` : '' })),
      { placeHolder: 'Select a tag to pull' }
    );
    if (tagPick) await controller.pull(`${picked.result.repoName}:${tagPick.label}`);
  });

  register('containers.registryDelete', async () => {
    const providerPick = await vscode.window.showQuickPick(
      [
        { label: 'Docker Hub', provider: 'dockerhub' as const },
        { label: 'Azure Container Registry (ACR)', provider: 'acr' as const },
      ],
      { placeHolder: 'Select the registry provider' }
    );
    if (!providerPick) return;
    if (providerPick.provider === 'dockerhub') {
      const image = await inputBox('Docker Hub repository (namespace/name)', '');
      if (!image || !image.trim()) return;
      const username = await inputBox('Docker Hub username', '');
      if (!username) return;
      const password = await vscode.window.showInputBox({
        prompt: 'Docker Hub password or access token',
        password: true,
      });
      if (password === undefined) return;
      if (!(await confirm(`Delete repository "${image.trim()}" from Docker Hub?`, 'Delete'))) return;
      await controller.deleteRemote('dockerhub', 'dockerhub', image.trim(), { username, password });
      return;
    }
    const snapshot = await controller.getSnapshot();
    const acrRegistries = snapshot.registries.filter((registry) => registry.provider === 'acr');
    let registry: string;
    if (acrRegistries.length > 0) {
      const picked = await vscode.window.showQuickPick(
        acrRegistries.map((item) => ({ label: item.name, description: item.id, id: item.id })),
        { placeHolder: 'Select an Azure Container Registry' }
      );
      if (!picked) return;
      registry = picked.id;
    } else {
      const typed = await inputBox('ACR login server (for example myregistry.azurecr.io)', '');
      if (!typed || !typed.trim()) return;
      registry = typed.trim();
    }
    let repositories: string[] = [];
    try {
      repositories = await controller.acrRepositories(registry);
    } catch (error) {
      vscode.window.showErrorMessage(errorMessage(error));
      return;
    }
    if (repositories.length === 0) {
      vscode.window.showInformationMessage('No repositories found in this registry.');
      return;
    }
    const repository = await vscode.window.showQuickPick(
      repositories.map((name) => ({ label: name })),
      { placeHolder: 'Select a repository' }
    );
    if (!repository) return;
    let tags: string[] = [];
    try {
      tags = (await controller.acrTags(registry, repository.label)).map((tag) => tag.name);
    } catch {
      tags = [];
    }
    let imageRef = repository.label;
    if (tags.length > 0) {
      const tagPick = await vscode.window.showQuickPick(
        [{ label: '(all tags)', description: 'Delete the entire repository' }, ...tags.map((tag) => ({ label: tag }))],
        { placeHolder: 'Select a tag to delete' }
      );
      if (!tagPick) return;
      if (tagPick.label !== '(all tags)') imageRef = `${repository.label}:${tagPick.label}`;
    }
    if (!(await confirm(`Delete ${imageRef} from ${registry}?`, 'Delete'))) return;
    await controller.deleteRemote('acr', registry, imageRef);
  });

  register('containers.runAzureCli', () => controller.runAzureCli());

  register('containers.deployToAzure', async () => {
    const image = await inputBox('Image to deploy (registry/image:tag)', '');
    if (!image || !image.trim()) return;
    let apps;
    try {
      apps = await controller.listAzureApps();
    } catch (error) {
      vscode.window.showErrorMessage(errorMessage(error));
      return;
    }
    if (apps.length === 0) {
      vscode.window.showInformationMessage('No Azure App Service web apps were found. Run "az login" first.');
      return;
    }
    const picked = await vscode.window.showQuickPick(
      apps.map((app) => ({
        label: app.name,
        description: app.resourceGroup,
        detail: app.hostName,
        app,
      })),
      { placeHolder: 'Select an Azure App Service to deploy to' }
    );
    if (!picked) return;
    if (!(await confirm(`Deploy ${image.trim()} to App Service "${picked.app.name}"?`, 'Deploy'))) return;
    await controller.deployToAzure(image.trim(), picked.app);
  });
}
