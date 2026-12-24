import {
  CommandError,
  execCompose,
  execContainer,
  getContainerCommand,
  getOrchestratorCommand,
  streamContainerOutput,
} from './client';
import { parseJsonLines, parseJsonOutput } from '../util';
import { listRegistries } from './registries';

export interface PortMapping {
  host: number;
  container: number;
  protocol: string;
}

export interface ContainerInfo {
  id: string;
  shortId: string;
  name: string;
  image: string;
  command: string;
  state: string;
  status: string;
  ports: PortMapping[];
  project?: string;
  service?: string;
  createdAt: string;
  labels: Record<string, string>;
}

export interface ImageInfo {
  id: string;
  shortId: string;
  repository: string;
  tag: string;
  reference: string;
  createdSince: string;
  size: string;
}

export interface VolumeInfo {
  name: string;
  driver: string;
  scope: string;
  mountpoint: string;
}

export interface NetworkInfo {
  id: string;
  shortId: string;
  name: string;
  driver: string;
  scope: string;
  ipv6: boolean;
  internal: boolean;
}

export interface ComposeServiceInfo {
  name: string;
  containerId?: string;
  containerName?: string;
  state: string;
  status: string;
  ports: PortMapping[];
}

export interface ComposeGroupInfo {
  name: string;
  status: string;
  configFiles: string[];
  services: ComposeServiceInfo[];
}

export interface RegistryInfo {
  id: string;
  name: string;
  provider: 'dockerhub' | 'acr' | 'generic';
  url: string;
}

export interface RuntimeInfo {
  containerCommand: string;
  orchestratorCommand: string;
  client: string;
  orchestrator: string;
  serverVersion?: string;
  available: boolean;
  error?: string;
}

export interface Snapshot {
  runtime: RuntimeInfo;
  containers: ContainerInfo[];
  images: ImageInfo[];
  volumes: VolumeInfo[];
  networks: NetworkInfo[];
  compose: ComposeGroupInfo[];
  registries: RegistryInfo[];
  error?: string;
  refreshedAt: number;
}

export interface RunContainerOptions {
  image: string;
  name?: string;
  ports?: PortMapping[];
  env?: string[];
  command?: string[];
  volumes?: string[];
  detach?: boolean;
  autoRemove?: boolean;
}

function parseLabels(raw: unknown): Record<string, string> {
  const labels: Record<string, string> = {};
  if (typeof raw !== 'string' || !raw.trim()) return labels;
  for (const pair of raw.split(',')) {
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    labels[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
  }
  return labels;
}

export function parsePorts(raw: unknown): PortMapping[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const seen = new Set<string>();
  const ports: PortMapping[] = [];
  const pattern = /(?:[^\s,]*:)?(\d+)(?:-\d+)?->(\d+)(?:-\d+)?\/([a-z]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    const host = Number(match[1]);
    const container = Number(match[2]);
    const protocol = match[3].toLowerCase();
    const key = `${host}/${container}/${protocol}`;
    if (seen.has(key) || !host || !container) continue;
    seen.add(key);
    ports.push({ host, container, protocol });
  }
  return ports;
}

function shortId(id: string): string {
  return id.replace(/^sha256:/, '').slice(0, 12);
}

interface RawContainer {
  ID?: string;
  Names?: string;
  Image?: string;
  Command?: string;
  State?: string;
  Status?: string;
  Ports?: string;
  CreatedAt?: string;
  Labels?: string;
}

interface RawImage {
  ID?: string;
  Repository?: string;
  Tag?: string;
  CreatedSince?: string;
  Size?: string;
}

interface RawVolume {
  Name?: string;
  Driver?: string;
  Scope?: string;
  Mountpoint?: string;
}

interface RawNetwork {
  ID?: string;
  Name?: string;
  Driver?: string;
  Scope?: string;
  IPv6?: string;
  Internal?: string;
}

export async function listContainers(): Promise<ContainerInfo[]> {
  const output = await execContainer([
    'ps',
    '-a',
    '--no-trunc',
    '--format',
    '{{json .}}',
  ]);
  return parseJsonLines<RawContainer>(output).map((raw) => {
    const labels = parseLabels(raw.Labels);
    const id = raw.ID ?? '';
    return {
      id,
      shortId: shortId(id),
      name: (raw.Names ?? '').replace(/^\//, ''),
      image: raw.Image ?? '',
      command: raw.Command ?? '',
      state: (raw.State ?? '').toLowerCase(),
      status: raw.Status ?? raw.State ?? '',
      ports: parsePorts(raw.Ports),
      project: labels['com.docker.compose.project'],
      service: labels['com.docker.compose.service'],
      createdAt: raw.CreatedAt ?? '',
      labels,
    };
  });
}

export async function listImages(): Promise<ImageInfo[]> {
  const output = await execContainer(['images', '--format', '{{json .}}']);
  return parseJsonLines<RawImage>(output).map((raw) => {
    const id = raw.ID ?? '';
    const repository = raw.Repository ?? '';
    const tag = raw.Tag ?? '';
    const dangling = repository === '<none>' || !repository;
    return {
      id,
      shortId: shortId(id),
      repository,
      tag,
      reference: dangling ? id : `${repository}:${tag}`,
      createdSince: raw.CreatedSince ?? '',
      size: raw.Size ?? '',
    };
  });
}

export async function listVolumes(): Promise<VolumeInfo[]> {
  try {
    const output = await execContainer(['volume', 'ls', '--format', '{{json .}}']);
    return parseJsonLines<RawVolume>(output).map((raw) => ({
      name: raw.Name ?? '',
      driver: raw.Driver ?? 'local',
      scope: raw.Scope ?? 'local',
      mountpoint: raw.Mountpoint ?? '',
    }));
  } catch {
    const output = await execContainer(['volume', 'ls', '-q']);
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((name) => ({ name, driver: 'local', scope: 'local', mountpoint: '' }));
  }
}

export async function listNetworks(): Promise<NetworkInfo[]> {
  const output = await execContainer(['network', 'ls', '--format', '{{json .}}']);
  return parseJsonLines<RawNetwork>(output).map((raw) => ({
    id: raw.ID ?? '',
    shortId: shortId(raw.ID ?? ''),
    name: raw.Name ?? '',
    driver: raw.Driver ?? '',
    scope: raw.Scope ?? '',
    ipv6: /true/i.test(raw.IPv6 ?? ''),
    internal: /true/i.test(raw.Internal ?? ''),
  }));
}

interface RawComposeProject {
  Name?: string;
  Status?: string;
  ConfigFiles?: string;
}

export async function listComposeGroups(containers: ContainerInfo[]): Promise<ComposeGroupInfo[]> {
  const groups = new Map<string, ComposeGroupInfo>();
  for (const container of containers) {
    if (!container.project) continue;
    let group = groups.get(container.project);
    if (!group) {
      const configFiles = (container.labels['com.docker.compose.project.config_files'] ?? '')
        .split(',')
        .map((file) => file.trim())
        .filter(Boolean);
      group = {
        name: container.project,
        status: '',
        configFiles,
        services: [],
      };
      groups.set(container.project, group);
    }
    group.services.push({
      name: container.service ?? container.name,
      containerId: container.id,
      containerName: container.name,
      state: container.state,
      status: container.status,
      ports: container.ports,
    });
  }
  try {
    const output = await execCompose(['ls', '-a', '--format', 'json']);
    const parsed = parseJsonOutput<RawComposeProject[]>(output) ?? [];
    for (const project of parsed) {
      const name = project.Name ?? '';
      if (!name) continue;
      let group = groups.get(name);
      if (!group) {
        group = { name, status: '', configFiles: [], services: [] };
        groups.set(name, group);
      }
      if (group.configFiles.length === 0 && project.ConfigFiles) {
        group.configFiles = project.ConfigFiles.split(',').map((file) => file.trim()).filter(Boolean);
      }
      if (project.Status && !group.status) {
        group.status = project.Status;
      }
    }
  } catch {
    // Ignore: grouping from container labels still works without compose CLI
  }
  const result = [...groups.values()];
  for (const group of result) {
    group.services.sort((a, b) => a.name.localeCompare(b.name));
    const running = group.services.filter((service) => service.state === 'running').length;
    if (!group.status) {
      group.status = `${running}/${group.services.length} running`;
    }
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

export async function collectRegistriesSafe(): Promise<RegistryInfo[]> {
  try {
    return await listRegistries();
  } catch {
    return [{ id: 'dockerhub', name: 'Docker Hub', provider: 'dockerhub', url: 'https://hub.docker.com' }];
  }
}

export async function getRuntimeInfo(): Promise<RuntimeInfo> {
  const containerCommand = getContainerCommand();
  const orchestratorCommand = getOrchestratorCommand();
  const info: RuntimeInfo = {
    containerCommand: containerCommand.join(' '),
    orchestratorCommand: orchestratorCommand.join(' '),
    client: containerCommand[0],
    orchestrator: orchestratorCommand[0],
    available: false,
  };
  try {
    const version = await execContainer(['version', '--format', '{{.Server.Version}}'], {
      timeout: 10000,
    });
    info.serverVersion = version.trim() || undefined;
    info.available = true;
  } catch (error) {
    info.error = error instanceof Error ? error.message : String(error);
  }
  return info;
}

export async function prune(scope: 'system' | 'container' | 'image' | 'volume' | 'network', options: { all?: boolean; volumes?: boolean } = {}): Promise<string> {
  if (scope === 'system') {
    const args = ['system', 'prune', '-f'];
    if (options.all) args.push('-a');
    if (options.volumes) args.push('--volumes');
    return execContainer(args, { timeout: 300000 });
  }
  if (scope === 'image' && options.all) {
    return execContainer(['image', 'prune', '-a', '-f'], { timeout: 300000 });
  }
  return execContainer([scope, 'prune', '-f'], { timeout: 300000 });
}

export async function containerAction(
  id: string,
  action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'remove'
): Promise<string> {
  if (action === 'remove') {
    return execContainer(['rm', '-f', id]);
  }
  return execContainer([action, id]);
}

export async function runContainer(options: RunContainerOptions): Promise<string> {
  const args = ['run'];
  if (options.autoRemove) args.push('--rm');
  if (options.detach !== false) args.push('-d');
  if (options.name) args.push('--name', options.name);
  for (const port of options.ports ?? []) {
    args.push('-p', `${port.host}:${port.container}/${port.protocol || 'tcp'}`);
  }
  for (const env of options.env ?? []) {
    if (env.trim()) args.push('-e', env.trim());
  }
  for (const volume of options.volumes ?? []) {
    if (volume.trim()) args.push('-v', volume.trim());
  }
  args.push(options.image);
  if (options.command && options.command.length > 0) args.push(...options.command);
  return execContainer(args, { timeout: 300000 });
}

export async function removeImage(ref: string, force = false): Promise<string> {
  return execContainer(force ? ['rmi', '-f', ref] : ['rmi', ref]);
}

export async function tagImage(source: string, target: string): Promise<string> {
  return execContainer(['tag', source, target]);
}

export async function createVolume(name: string, driver?: string): Promise<string> {
  const args = ['volume', 'create'];
  if (driver) args.push('--driver', driver);
  args.push(name);
  return execContainer(args);
}

export async function removeVolume(name: string, force = false): Promise<string> {
  return execContainer(force ? ['volume', 'rm', '-f', name] : ['volume', 'rm', name]);
}

export async function createNetwork(name: string, driver?: string): Promise<string> {
  const args = ['network', 'create'];
  if (driver) args.push('--driver', driver);
  args.push(name);
  return execContainer(args);
}

export async function removeNetwork(name: string): Promise<string> {
  return execContainer(['network', 'rm', name]);
}

export async function inspectResource(
  kind: 'container' | 'image' | 'volume' | 'network',
  id: string
): Promise<string> {
  if (kind === 'container') return execContainer(['inspect', id]);
  if (kind === 'image') return execContainer(['image', 'inspect', id]);
  if (kind === 'volume') return execContainer(['volume', 'inspect', id]);
  return execContainer(['network', 'inspect', id]);
}

export async function pullImage(
  ref: string,
  onData: (chunk: string) => void
): Promise<string> {
  return streamContainerOutput(['pull', ref], onData);
}

export async function pushImage(
  ref: string,
  onData: (chunk: string) => void
): Promise<string> {
  return streamContainerOutput(['push', ref], onData);
}

export async function buildImage(
  options: { tag: string; dockerfile?: string; context?: string },
  onData: (chunk: string) => void
): Promise<string> {
  const args = ['build', '-t', options.tag];
  if (options.dockerfile) args.push('-f', options.dockerfile);
  args.push(options.context || '.');
  return streamContainerOutput(args, onData, { cwd: options.context || '.' });
}

export async function isDaemonReachable(): Promise<boolean> {
  try {
    await execContainer(['version', '--format', '{{.Server.Version}}'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export { CommandError };
