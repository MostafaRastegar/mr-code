import { homedir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import * as vscode from 'vscode';
import {
  execCompose,
  execContainer,
  getContainerCommand,
  getOrchestratorCommand,
  spawnCommand,
} from './docker/client';
import {
  acrDelete,
  acrLogin,
  acrRepositories,
  acrTags,
  deployToAzureAppService,
  dockerHubDelete,
  dockerHubSearch,
  dockerHubTags,
  listAzureWebApps,
  listRegistries,
  registryLogin,
  registryLogout,
  type AzureWebApp,
} from './docker/registries';
import {
  collectRegistriesSafe,
  containerAction,
  createNetwork,
  createVolume,
  getRuntimeInfo,
  inspectResource,
  listComposeGroups,
  listContainers,
  listImages,
  listNetworks,
  listVolumes,
  prune,
  removeImage,
  removeNetwork,
  removeVolume,
  runContainer,
  tagImage,
  type RunContainerOptions,
  type Snapshot,
} from './docker/resources';
import { ContainerPanels } from './ui/panels';
import { openExternalTerminal } from './ui/terminal';
import { errorMessage, parseJsonOutput } from './util';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface ContainerControllerHooks {
  onToast?: (kind: ToastKind, message: string) => void;
  onStateChanged?: () => void;
}

export class ContainerController implements vscode.Disposable {
  readonly panels: ContainerPanels;
  private readonly output: vscode.OutputChannel;
  hooks: ContainerControllerHooks = {};

  constructor(readonly extensionUri: vscode.Uri) {
    this.panels = new ContainerPanels();
    this.output = vscode.window.createOutputChannel('Container Tools');
  }

  private toast(kind: ToastKind, message: string): void {
    this.hooks.onToast?.(kind, message);
    this.output.appendLine(`[${new Date().toISOString()}] [${kind}] ${message}`);
  }

  private changed(): void {
    this.hooks.onStateChanged?.();
  }

  requestRefresh(): void {
    this.changed();
  }

  private async reportError(error: unknown, context: string): Promise<void> {
    const message = `${context}: ${errorMessage(error)}`;
    this.toast('error', message);
    try {
      vscode.window.showErrorMessage(message);
    } catch {
      // ignore
    }
  }

  async getSnapshot(): Promise<Snapshot> {
    const runtime = await getRuntimeInfo();
    const errors: string[] = [];
    const safely = async <T>(label: string, task: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await task();
      } catch (error) {
        const message = errorMessage(error);
        if (message) errors.push(`${label}: ${message}`);
        return fallback;
      }
    };

    const [containers, images, volumes, networks, registries] = await Promise.all([
      safely('containers', listContainers, []),
      safely('images', listImages, []),
      safely('volumes', listVolumes, []),
      safely('networks', listNetworks, []),
      collectRegistriesSafe(),
    ]);
    const compose = await safely('compose', () => listComposeGroups(containers), []);
    const error = !runtime.available
      ? runtime.error || `Container runtime "${runtime.containerCommand}" is not available.`
      : errors[0];
    return {
      runtime,
      containers,
      images,
      volumes,
      networks,
      compose,
      registries,
      error,
      refreshedAt: Date.now(),
    };
  }

  async containerAction(
    id: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'remove',
    name?: string
  ): Promise<void> {
    try {
      await containerAction(id, action);
      this.toast('success', `${action[0].toUpperCase()}${action.slice(1)} ${name || id.slice(0, 12)} completed.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to ${action} container ${name || id.slice(0, 12)}`);
    }
  }

  async runContainer(options: RunContainerOptions): Promise<void> {
    try {
      const result = await runContainer(options);
      this.toast('success', `Started container ${options.name ? `"${options.name}" ` : ''}from ${options.image}.`);
      if (result.trim()) this.output.appendLine(result.trim());
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to run ${options.image}`);
    }
  }

  async pull(ref: string): Promise<void> {
    this.panels.showStream(
      `pull:${ref}`,
      `Pull: ${ref}`,
      () => spawnCommand(getContainerCommand(), ['pull', ref], { onData: () => {} })
    );
    setTimeout(() => this.changed(), 2000);
  }

  async push(ref: string): Promise<void> {
    this.panels.showStream(
      `push:${ref}`,
      `Push: ${ref}`,
      () => spawnCommand(getContainerCommand(), ['push', ref], { onData: () => {} })
    );
  }

  async build(options: { tag: string; dockerfile?: string; context?: string }): Promise<void> {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const baseDir = workspace || process.cwd();
    const contextInput = (options.context || '.').trim() || '.';
    const contextPath = isAbsolute(contextInput) ? contextInput : resolve(baseDir, contextInput);
    const dockerfileInput = options.dockerfile?.trim();
    const dockerfilePath = dockerfileInput
      ? isAbsolute(dockerfileInput)
        ? dockerfileInput
        : resolve(baseDir, dockerfileInput)
      : undefined;
    const args = ['build', '-t', options.tag];
    if (dockerfilePath) args.push('-f', dockerfilePath);
    args.push(contextPath);
    this.panels.showStream(
      `build:${options.tag}`,
      `Build: ${options.tag}`,
      () =>
        spawnCommand(getContainerCommand(), args, {
          cwd: baseDir,
          onData: () => {},
        })
    );
    setTimeout(() => this.changed(), 2000);
  }

  async removeImage(ref: string, force = false): Promise<void> {
    try {
      await removeImage(ref, force);
      this.toast('success', `Removed image ${ref}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to remove image ${ref}`);
    }
  }

  async tag(source: string, target: string): Promise<void> {
    try {
      await tagImage(source, target);
      this.toast('success', `Tagged ${source} as ${target}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to tag ${source}`);
    }
  }

  async prune(scope: 'system' | 'container' | 'image' | 'volume' | 'network', options: { all?: boolean; volumes?: boolean } = {}): Promise<void> {
    try {
      const output = await prune(scope, options);
      this.toast('success', output.trim() || `Pruned ${scope}.`);
      this.output.appendLine(output);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to prune ${scope}`);
    }
  }

  async lnVolumeCreate(name: string, driver?: string): Promise<void> {
    try {
      await createVolume(name, driver);
      this.toast('success', `Created volume ${name}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to create volume ${name}`);
    }
  }

  async lnVolumeRemove(name: string, force = false): Promise<void> {
    try {
      await removeVolume(name, force);
      this.toast('success', `Removed volume ${name}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to remove volume ${name}`);
    }
  }

  async networkCreate(name: string, driver?: string): Promise<void> {
    try {
      await createNetwork(name, driver);
      this.toast('success', `Created network ${name}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to create network ${name}`);
    }
  }

  async networkRemove(name: string): Promise<void> {
    try {
      await removeNetwork(name);
      this.toast('success', `Removed network ${name}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to remove network ${name}`);
    }
  }

  async composeAction(
    project: string,
    configFiles: string[],
    action: 'up' | 'down' | 'start' | 'stop' | 'restart' | 'ps' | 'logs',
    services: string[] = []
  ): Promise<void> {
    const base = ['-p', project];
    for (const file of configFiles) base.push('-f', file);
    try {
      if (action === 'logs') {
        this.openLogsForCompose(project, configFiles, services);
        return;
      }
      if (action === 'up') {
        const args = [...base, 'up', '-d', ...services];
        const opened = await openExternalTerminal(
          `Compose Up: ${project}`,
          [...getOrchestratorCommand(), ...args]
        );
        if (opened) {
          setTimeout(() => this.changed(), 2500);
        }
        return;
      }
      if (action === 'ps') {
        const output = await execCompose([...base, 'ps', '-a']);
        this.output.appendLine(output || '(no containers)');
        this.output.show(true);
        return;
      }
      if (action === 'down') {
        const output = await execCompose([...base, 'down', '--remove-orphans'], { timeout: 180000 });
        this.output.appendLine(output);
      } else {
        const output = await execCompose([...base, action, ...services], { timeout: 180000 });
        this.output.appendLine(output);
      }
      this.toast('success', `Compose ${action} completed for ${project}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Compose ${action} failed for ${project}`);
    }
  }

  async inspect(kind: 'container' | 'image' | 'volume' | 'network', id: string, title: string): Promise<void> {
    try {
      const raw = await inspectResource(kind, id);
      let content = raw;
      try {
        content = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        // keep raw output
      }
      this.output.appendLine(`Inspect ${kind}: ${title}`);
      this.output.appendLine(content);
      this.output.show(true);
    } catch (error) {
      await this.reportError(error, `Failed to inspect ${title}`);
    }
  }

  async execShell(container: { id: string; name: string; state: string }): Promise<void> {
    if (container.state !== 'running') {
      this.toast('warning', `Container "${container.name}" is not running.`);
      return;
    }
    const command = [...getContainerCommand(), 'exec', '-it', container.id, 'sh'];
    await openExternalTerminal(`Container: ${container.name}`, command);
  }

  async openLogsForContainer(id: string, name: string): Promise<void> {
    this.panels.logsForContainer(id, name);
  }

  openLogsForCompose(project: string, configFiles: string[], services: string[] = []): void {
    this.panels.logsForCompose(configFiles, project, services);
  }

  openPort(port: number, mode: 'external' | 'integrated'): void {
    this.panels.openBrowser(port, mode === 'external');
  }

  async runAzureCli(): Promise<void> {
    const command = [
      ...getContainerCommand(),
      'run',
      '--rm',
      '-it',
      '-v',
      `${homedir()}/.azure:/root/.azure`,
      'mcr.microsoft.com/azure-cli:latest',
    ];
    const opened = await openExternalTerminal('Azure CLI', command);
    if (opened) this.toast('info', 'Azure CLI container started in a terminal window.');
  }

  async listAzureApps(): Promise<AzureWebApp[]> {
    return listAzureWebApps();
  }

  async deployToAzure(image: string, app: AzureWebApp): Promise<void> {
    try {
      const output = await deployToAzureAppService(image, app);
      this.output.appendLine(output);
      this.toast('success', `Updated App Service "${app.name}" to use ${image}.`);
    } catch (error) {
      await this.reportError(error, `Failed to deploy ${image} to App Service "${app.name}"`);
    }
  }

  async login(registry: string, provider: string, username: string, password: string): Promise<void> {
    try {
      const output = provider === 'acr' ? await acrLogin(registry) : await registryLogin(registry, username, password);
      this.output.appendLine(output);
      this.toast('success', `Logged in to ${registry}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Login to ${registry} failed`);
    }
  }

  async logout(registry: string): Promise<void> {
    try {
      await registryLogout(registry);
      this.toast('success', `Logged out of ${registry}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Logout from ${registry} failed`);
    }
  }

  async searchHub(query: string) {
    return dockerHubSearch(query);
  }

  async hubTags(image: string) {
    return dockerHubTags(image);
  }

  async acrRepositories(registry: string) {
    return acrRepositories(registry);
  }

  async acrTags(registry: string, repository: string) {
    return acrTags(registry, repository);
  }

  async deleteRemote(
    provider: 'dockerhub' | 'acr' | 'generic',
    registry: string,
    image: string,
    credentials?: { username: string; password: string }
  ): Promise<void> {
    try {
      if (provider === 'dockerhub') {
        if (!credentials) throw new Error('Docker Hub credentials are required to delete a remote image.');
        await dockerHubDelete(image, credentials.username, credentials.password);
      } else if (provider === 'acr') {
        const output = await acrDelete(registry, image);
        this.output.appendLine(output);
      } else {
        throw new Error(`Remote delete is not supported for registry provider "${provider}".`);
      }
      this.toast('success', `Deleted ${image} from ${provider === 'acr' ? registry : 'Docker Hub'}.`);
      this.changed();
    } catch (error) {
      await this.reportError(error, `Failed to delete remote image ${image}`);
    }
  }

  async composeServices(configFiles: string[]): Promise<string[]> {
    const args: string[] = [];
    for (const file of configFiles) args.push('-f', file);
    const output = await execCompose([...args, 'config', '--services']);
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  async composeProjects(): Promise<Array<{ name: string; configFiles: string[] }>> {
    try {
      const output = await execCompose(['ls', '-a', '--format', 'json']);
      const parsed =
        parseJsonOutput<Array<{ Name?: string; ConfigFiles?: string }>>(output) ?? [];
      return parsed
        .filter((item) => !!item.Name)
        .map((item) => ({
          name: item.Name as string,
          configFiles: (item.ConfigFiles ?? '')
            .split(',')
            .map((file) => file.trim())
            .filter(Boolean),
        }));
    } catch {
      return [];
    }
  }

  async composePs(configFiles: string[], project: string): Promise<void> {
    await this.composeAction(project, configFiles, 'ps');
  }

  get runtimeLabel(): string {
    return getOrchestratorCommand().join(' ');
  }

  showOutput(): void {
    this.output.show(true);
  }

  dispose(): void {
    this.panels.dispose();
    try {
      this.output.dispose();
    } catch {
      // ignore
    }
  }
}

export { listRegistries, getOrchestratorCommand };
