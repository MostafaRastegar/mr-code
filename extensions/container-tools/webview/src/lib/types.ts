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

export interface DockerHubResult {
  repoName: string;
  description: string;
  stars: number;
  pulls: number;
  official: boolean;
}

export interface RegistryTag {
  name: string;
  size?: number;
  updated?: string;
}

export interface AzureWebApp {
  name: string;
  resourceGroup: string;
  hostName?: string;
  location?: string;
}
