import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconBox,
  IconCloud,
  IconCloudUpload,
  IconDatabase,
  IconExternalLink,
  IconFileText,
  IconFolderPlus,
  IconHammer,
  IconInfoCircle,
  IconLogin,
  IconLogout,
  IconNetwork,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconRotateClockwise,
  IconSearch,
  IconSettings,
  IconStack2,
  IconTag,
  IconTerminal2,
  IconTrash,
  IconUpload,
  IconWorld,
} from '@tabler/icons-react';
import { errorText, getSavedState, onEvent, postReady, request, saveState } from './lib/api';
import type {
  AzureWebApp,
  ComposeGroupInfo,
  ContainerInfo,
  DockerHubResult,
  ImageInfo,
  NetworkInfo,
  RegistryInfo,
  RegistryTag,
  Snapshot,
  VolumeInfo,
} from './lib/types';
import {
  ActionButton,
  Field,
  IconButton,
  Modal,
  Section,
  StateDot,
  Toasts,
  type ToastItem,
} from './components/ui';

type ModalState =
  | { type: 'confirm'; title: string; message: string; confirmLabel: string; danger?: boolean; resolve: (ok: boolean) => void }
  | { type: 'run'; image?: string }
  | { type: 'pull'; ref?: string }
  | { type: 'build' }
  | { type: 'tag'; source: string }
  | { type: 'create'; kind: 'volume' | 'network' }
  | { type: 'prune' }
  | { type: 'composeSelect'; group: ComposeGroupInfo }
  | { type: 'login'; registry: RegistryInfo }
  | { type: 'deleteRemote'; provider: 'dockerhub' | 'acr'; registryId?: string; image?: string }
  | { type: 'deploy'; image?: string };

const MAX_TOASTS = 4;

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

function formatTime(timestamp?: number): string {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleTimeString();
}

function imageDisplay(image: ImageInfo): string {
  return image.repository === '<none>' || !image.repository ? image.shortId : image.reference;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => getSavedState<Snapshot>() ?? null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [expandedContainers, setExpandedContainers] = useState<Set<string>>(new Set());
  const [expandedCompose, setExpandedCompose] = useState<Set<string>>(new Set());
  const [expandedImages, setExpandedImages] = useState<Set<string>>(new Set());
  const [expandedRegistries, setExpandedRegistries] = useState<Set<string>>(new Set());
  const [containerFilter, setContainerFilter] = useState('');
  const [imageFilter, setImageFilter] = useState('');
  const toastCounter = useRef(0);

  const addToast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = ++toastCounter.current;
    setToasts((current) => [...current.slice(-(MAX_TOASTS - 1)), { id, kind, message }]);
    setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, kind === 'error' ? 7000 : 4000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    let received = false;
    const offSnapshot = onEvent<Snapshot>('snapshot', (payload) => {
      if (!payload) return;
      received = true;
      setSnapshot(payload);
      saveState(payload);
    });
    const offToast = onEvent<{ kind: ToastItem['kind']; message: string }>('toast', (payload) => {
      if (payload?.message) addToast(payload.kind || 'info', payload.message);
    });
    postReady();
    let attempts = 0;
    const retry = setInterval(() => {
      if (received || attempts > 10) {
        clearInterval(retry);
        return;
      }
      attempts++;
      postReady();
    }, 800);
    return () => {
      offSnapshot();
      offToast();
      clearInterval(retry);
    };
  }, [addToast]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await request<Snapshot>('refresh');
      setSnapshot(next);
      saveState(next);
    } catch (error) {
      addToast('error', errorText(error));
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  const run = useCallback(
    async (
      method: string,
      args: Record<string, unknown> = {},
      busy?: { key: string; action?: string }
    ): Promise<any> => {
      if (busy?.key) {
        setPending((current) => ({ ...current, [busy.key]: busy.action ?? 'busy' }));
      }
      try {
        return await request(method, args);
      } catch (error) {
        addToast('error', errorText(error));
        return undefined;
      } finally {
        if (busy?.key) {
          const key = busy.key;
          setPending((current) => {
            if (!(key in current)) return current;
            const next = { ...current };
            delete next[key];
            return next;
          });
        }
      }
    },
    [addToast]
  );

  const pendingOf = useCallback((key: string): string | undefined => pending[key], [pending]);

  const confirm = useCallback(
    (title: string, message: string, confirmLabel: string, danger = true): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        setModal({
          type: 'confirm',
          title,
          message,
          confirmLabel,
          danger,
          resolve: (ok) => {
            setModal(null);
            resolve(ok);
          },
        });
      }),
    []
  );

  const toggleSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) => {
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const snapshotData = snapshot;
  const containers = snapshotData?.containers ?? [];
  const images = snapshotData?.images ?? [];
  const volumes = snapshotData?.volumes ?? [];
  const networks = snapshotData?.networks ?? [];
  const compose = snapshotData?.compose ?? [];
  const registries = snapshotData?.registries ?? [];

  const filteredContainers = useMemo(() => {
    const query = containerFilter.trim().toLowerCase();
    if (!query) return containers;
    return containers.filter(
      (container) =>
        container.name.toLowerCase().includes(query) ||
        container.image.toLowerCase().includes(query) ||
        (container.project ?? '').toLowerCase().includes(query) ||
        container.status.toLowerCase().includes(query)
    );
  }, [containers, containerFilter]);

  const filteredImages = useMemo(() => {
    const query = imageFilter.trim().toLowerCase();
    if (!query) return images;
    return images.filter((image) =>
      `${image.repository}:${image.tag} ${image.shortId}`.toLowerCase().includes(query)
    );
  }, [images, imageFilter]);

  const containerAction = (container: ContainerInfo, action: string) => {
    void run(
      'containerAction',
      { id: container.id, action, name: container.name },
      { key: `container:${container.id}`, action }
    );
  };

  const removeContainer = async (container: ContainerInfo) => {
    const ok = await confirm(
      'Remove container',
      `Remove container "${container.name}"? This cannot be undone.`,
      'Remove'
    );
    if (ok) {
      void run(
        'containerAction',
        { id: container.id, action: 'remove', name: container.name },
        { key: `container:${container.id}`, action: 'remove' }
      );
    }
  };

  const removeImage = async (image: ImageInfo) => {
    const ok = await confirm(
      'Remove image',
      `Remove image "${imageDisplay(image)}"?`,
      'Remove'
    );
    if (ok) {
      void run('imageRemove', { ref: image.reference, force: true }, { key: `image:${image.id}`, action: 'remove' });
    }
  };

  const removeVolume = async (volume: VolumeInfo) => {
    const ok = await confirm(
      'Remove volume',
      `Remove volume "${volume.name}"? Data stored in it will be lost.`,
      'Remove'
    );
    if (ok) {
      void run('volumeRemove', { name: volume.name }, { key: `volume:${volume.name}`, action: 'remove' });
    }
  };

  const removeNetwork = async (network: NetworkInfo) => {
    const ok = await confirm('Remove network', `Remove network "${network.name}"?`, 'Remove');
    if (ok) {
      void run('networkRemove', { name: network.name }, { key: `network:${network.id}`, action: 'remove' });
    }
  };

  const composeAction = (group: ComposeGroupInfo, action: string, services?: string[]) => {
    void run(
      'composeAction',
      {
        project: group.name,
        configFiles: group.configFiles,
        action,
        services: services ?? [],
      },
      { key: `compose:${group.name}`, action }
    );
  };

  const composeDown = async (group: ComposeGroupInfo) => {
    const ok = await confirm(
      'Compose Down',
      `Stop and remove the Compose project "${group.name}"?`,
      'Compose Down'
    );
    if (ok) composeAction(group, 'down');
  };

  return (
    <div className="ct-app">
      <header className="ct-header">
        <div className="ct-header-title">
          <IconBox size={15} />
          <span>Containers</span>
          {snapshotData?.runtime.serverVersion && (
            <span className="ct-runtime-badge" title={snapshotData.runtime.containerCommand}>
              {snapshotData.runtime.client} {snapshotData.runtime.serverVersion}
            </span>
          )}
        </div>
        <div className="ct-header-actions">
          <IconButton title="Refresh" onClick={() => void refresh()}>
            <IconRefresh size={15} className={loading ? 'ct-spin' : undefined} />
          </IconButton>
          <IconButton title="Add Docker Files to Workspace" onClick={() => void run('addDockerFiles')}>
            <IconFolderPlus size={15} />
          </IconButton>
          <IconButton title="Prune System" onClick={() => setModal({ type: 'prune' })}>
            <IconTrash size={15} />
          </IconButton>
          <IconButton title="Run Azure CLI" onClick={() => void run('runAzureCli')}>
            <IconTerminal2 size={15} />
          </IconButton>
          <IconButton title="Container Tools Settings" onClick={() => void run('openSettings')}>
            <IconSettings size={15} />
          </IconButton>
        </div>
      </header>

      {snapshotData?.error && (
        <div className="ct-banner error">
          <IconAlertTriangle size={14} />
          <div>
            <div className="ct-banner-title">Container runtime unavailable</div>
            <div className="ct-banner-text">{snapshotData.error}</div>
          </div>
        </div>
      )}

      {!snapshotData && (
        <div className="ct-loading">
          <IconRefresh size={16} className="ct-spin" />
          <span>Connecting to container runtime...</span>
        </div>
      )}

      {snapshotData && (
        <div className="ct-sections">
          <Section
            title="Containers"
            icon={<IconBox size={14} />}
            count={containers.length}
            actions={
              <IconButton title="Refresh containers" onClick={() => void refresh()}>
                <IconRefresh size={13} />
              </IconButton>
            }
          >
            {containers.length > 0 && (
              <div className="ct-search">
                <IconSearch size={13} />
                <input
                  className="ct-search-input"
                  placeholder="Filter containers"
                  value={containerFilter}
                  onChange={(event) => setContainerFilter(event.target.value)}
                />
              </div>
            )}
            {containers.length === 0 && (
              <div className="ct-empty">
                No containers yet. Use <strong>Run Container</strong> or start a Compose project.
              </div>
            )}
            {filteredContainers.map((container) => {
              const expanded = expandedContainers.has(container.id);
              const running = container.state === 'running';
              const paused = container.state === 'paused';
              const containerBusy = pendingOf(`container:${container.id}`);
              return (
                <div key={container.id} className={`ct-item${expanded ? ' expanded' : ''}`}>
                  <div className="ct-row" onClick={() => toggleSet(setExpandedContainers, container.id)}>
                    <span className="ct-chevron">
                      {expanded ? '▾' : '▸'}
                    </span>
                    <StateDot state={container.state} />
                    <div className="ct-row-main">
                      <div className="ct-row-name" title={container.name}>
                        {container.name || container.shortId}
                        {container.project && (
                          <span className="ct-badge">{container.service || container.project}</span>
                        )}
                      </div>
                      <div className="ct-row-sub" title={container.image}>
                        {container.image} · {container.status}
                      </div>
                    </div>
                    <div className="ct-row-actions">
                      {running ? (
                        <IconButton
                          title="Stop"
                          loading={containerBusy === 'stop'}
                          disabled={Boolean(containerBusy) && containerBusy !== 'stop'}
                          onClick={() => containerAction(container, 'stop')}
                        >
                          <IconPlayerStop size={14} />
                        </IconButton>
                      ) : (
                        <IconButton
                          title={paused ? 'Unpause' : 'Start'}
                          loading={containerBusy === (paused ? 'unpause' : 'start')}
                          disabled={Boolean(containerBusy) && containerBusy !== (paused ? 'unpause' : 'start')}
                          onClick={() => containerAction(container, paused ? 'unpause' : 'start')}
                        >
                          <IconPlayerPlay size={14} />
                        </IconButton>
                      )}
                      <IconButton
                        title="Restart"
                        loading={containerBusy === 'restart'}
                        disabled={Boolean(containerBusy) && containerBusy !== 'restart'}
                        onClick={() => containerAction(container, 'restart')}
                      >
                        <IconRotateClockwise size={14} />
                      </IconButton>
                      <IconButton
                        title="Logs"
                        disabled={Boolean(containerBusy)}
                        onClick={() =>
                          void run('containerLogs', { id: container.id, name: container.name })
                        }
                      >
                        <IconFileText size={14} />
                      </IconButton>
                      <IconButton
                        title="Remove"
                        danger
                        loading={containerBusy === 'remove'}
                        disabled={Boolean(containerBusy) && containerBusy !== 'remove'}
                        onClick={() => void removeContainer(container)}
                      >
                        <IconTrash size={14} />
                      </IconButton>
                    </div>
                  </div>
                  {expanded && (
                    <div className="ct-detail">
                      <div className="ct-meta">
                        <span><b>ID</b> {container.shortId}</span>
                        <span><b>Image</b> {container.image}</span>
                        <span><b>Command</b> {container.command || '—'}</span>
                        <span><b>Status</b> {container.status}</span>
                        {container.project && <span><b>Compose</b> {container.project}</span>}
                      </div>
                      {container.ports.length > 0 && (
                        <div className="ct-port-list">
                          {container.ports.map((port) => (
                            <div key={`${port.host}-${port.container}-${port.protocol}`} className="ct-port">
                              <span className="ct-port-label">
                                :{port.host} → {port.container}/{port.protocol}
                              </span>
                              <IconButton
                                title={`Open localhost:${port.host} in external browser`}
                                onClick={() => void run('openPort', { port: port.host, mode: 'external' })}
                              >
                                <IconExternalLink size={13} />
                              </IconButton>
                              <IconButton
                                title={`Open localhost:${port.host} in integrated browser`}
                                onClick={() => void run('openPort', { port: port.host, mode: 'integrated' })}
                              >
                                <IconWorld size={13} />
                              </IconButton>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="ct-detail-actions">
                        <ActionButton
                          label="Logs"
                          icon={<IconFileText size={13} />}
                          disabled={Boolean(containerBusy)}
                          onClick={() => void run('containerLogs', { id: container.id, name: container.name })}
                        />
                        {running && (
                          <ActionButton
                            label="Terminal"
                            icon={<IconTerminal2 size={13} />}
                            disabled={Boolean(containerBusy)}
                            onClick={() =>
                              void run('containerExec', {
                                id: container.id,
                                name: container.name,
                                state: container.state,
                              })
                            }
                          />
                        )}
                        {running ? (
                          <ActionButton
                            label="Stop"
                            loading={containerBusy === 'stop'}
                            disabled={Boolean(containerBusy) && containerBusy !== 'stop'}
                            icon={<IconPlayerStop size={13} />}
                            onClick={() => containerAction(container, 'stop')}
                          />
                        ) : paused ? (
                          <ActionButton
                            label="Unpause"
                            loading={containerBusy === 'unpause'}
                            disabled={Boolean(containerBusy) && containerBusy !== 'unpause'}
                            icon={<IconPlayerPlay size={13} />}
                            onClick={() => containerAction(container, 'unpause')}
                          />
                        ) : (
                          <ActionButton
                            label="Start"
                            loading={containerBusy === 'start'}
                            disabled={Boolean(containerBusy) && containerBusy !== 'start'}
                            icon={<IconPlayerPlay size={13} />}
                            onClick={() => containerAction(container, 'start')}
                          />
                        )}
                        <ActionButton
                          label="Restart"
                          loading={containerBusy === 'restart'}
                          disabled={Boolean(containerBusy) && containerBusy !== 'restart'}
                          icon={<IconRotateClockwise size={13} />}
                          onClick={() => containerAction(container, 'restart')}
                        />
                        {running && (
                          <ActionButton
                            label="Pause"
                            loading={containerBusy === 'pause'}
                            disabled={Boolean(containerBusy) && containerBusy !== 'pause'}
                            icon={<IconPlayerPause size={13} />}
                            onClick={() => containerAction(container, 'pause')}
                          />
                        )}
                        <ActionButton
                          label="Inspect"
                          icon={<IconInfoCircle size={13} />}
                          disabled={Boolean(containerBusy)}
                          onClick={() =>
                            void run('inspect', {
                              kind: 'container',
                              id: container.id,
                              title: container.name,
                            })
                          }
                        />
                        <ActionButton
                          label="Remove"
                          danger
                          loading={containerBusy === 'remove'}
                          disabled={Boolean(containerBusy) && containerBusy !== 'remove'}
                          icon={<IconTrash size={13} />}
                          onClick={() => void removeContainer(container)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Section>

          <Section title="Compose" icon={<IconStack2 size={14} />} count={compose.length}>
            {compose.length === 0 && (
              <div className="ct-empty">
                No Compose groups. Start a project with <strong>Compose Up</strong> from the Command
                Palette or add Docker files.
              </div>
            )}
            {compose.map((group) => {
              const expanded = expandedCompose.has(group.name);
              const composeBusy = pendingOf(`compose:${group.name}`);
              return (
                <div key={group.name} className={`ct-item compose${expanded ? ' expanded' : ''}`}>
                  <div className="ct-row" onClick={() => toggleSet(setExpandedCompose, group.name)}>
                    <span className="ct-chevron">{expanded ? '▾' : '▸'}</span>
                    <IconStack2 size={14} className="ct-compose-icon" />
                    <div className="ct-row-main">
                      <div className="ct-row-name">{group.name}</div>
                      <div className="ct-row-sub" title={group.configFiles.join(', ')}>
                        {group.status} · {group.services.length} service
                        {group.services.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div className="ct-row-actions">
                      <IconButton
                        title="Compose Up"
                        loading={composeBusy === 'up'}
                        disabled={Boolean(composeBusy) && composeBusy !== 'up'}
                        onClick={() => composeAction(group, 'up')}
                      >
                        <IconPlayerPlay size={14} />
                      </IconButton>
                      <IconButton
                        title="Compose Logs"
                        disabled={Boolean(composeBusy)}
                        onClick={() => composeAction(group, 'logs')}
                      >
                        <IconFileText size={14} />
                      </IconButton>
                      <IconButton
                        title="Compose Down"
                        danger
                        loading={composeBusy === 'down'}
                        disabled={Boolean(composeBusy) && composeBusy !== 'down'}
                        onClick={() => void composeDown(group)}
                      >
                        <IconPlayerStop size={14} />
                      </IconButton>
                    </div>
                  </div>
                  {expanded && (
                    <div className="ct-detail">
                      <div className="ct-detail-actions">
                        <ActionButton
                          label="Up"
                          primary
                          loading={composeBusy === 'up'}
                          disabled={Boolean(composeBusy) && composeBusy !== 'up'}
                          icon={<IconPlayerPlay size={13} />}
                          onClick={() => composeAction(group, 'up')}
                        />
                        <ActionButton
                          label="Up - Select Services"
                          disabled={Boolean(composeBusy)}
                          icon={<IconStack2 size={13} />}
                          onClick={() => setModal({ type: 'composeSelect', group })}
                        />
                        <ActionButton
                          label="Start"
                          loading={composeBusy === 'start'}
                          disabled={Boolean(composeBusy) && composeBusy !== 'start'}
                          icon={<IconPlayerPlay size={13} />}
                          onClick={() => composeAction(group, 'start')}
                        />
                        <ActionButton
                          label="Stop"
                          loading={composeBusy === 'stop'}
                          disabled={Boolean(composeBusy) && composeBusy !== 'stop'}
                          icon={<IconPlayerStop size={13} />}
                          onClick={() => composeAction(group, 'stop')}
                        />
                        <ActionButton
                          label="Restart"
                          loading={composeBusy === 'restart'}
                          disabled={Boolean(composeBusy) && composeBusy !== 'restart'}
                          icon={<IconRotateClockwise size={13} />}
                          onClick={() => composeAction(group, 'restart')}
                        />
                        <ActionButton
                          label="Logs"
                          disabled={Boolean(composeBusy)}
                          icon={<IconFileText size={13} />}
                          onClick={() => composeAction(group, 'logs')}
                        />
                        <ActionButton
                          label="PS"
                          loading={composeBusy === 'ps'}
                          disabled={Boolean(composeBusy) && composeBusy !== 'ps'}
                          icon={<IconInfoCircle size={13} />}
                          onClick={() => composeAction(group, 'ps')}
                        />
                        <ActionButton
                          label="Down"
                          danger
                          loading={composeBusy === 'down'}
                          disabled={Boolean(composeBusy) && composeBusy !== 'down'}
                          icon={<IconTrash size={13} />}
                          onClick={() => void composeDown(group)}
                        />
                      </div>
                      {group.configFiles.length > 0 && (
                        <div className="ct-meta">
                          <span><b>Files</b> {group.configFiles.join(', ')}</span>
                        </div>
                      )}
                      <div className="ct-service-list">
                        {group.services.map((service) => {
                          const serviceContainer = containers.find(
                            (container) => container.id === service.containerId
                          );
                          const serviceBusy = serviceContainer
                            ? pendingOf(`container:${serviceContainer.id}`)
                            : undefined;
                          return (
                            <div key={service.name} className="ct-service-row">
                              <StateDot state={service.state} />
                              <span className="ct-service-name">{service.name}</span>
                              <span className="ct-service-status">{service.status}</span>
                              <IconButton
                                title="Service logs"
                                disabled={Boolean(serviceBusy)}
                                onClick={() =>
                                  serviceContainer
                                    ? void run('containerLogs', {
                                        id: service.containerId ?? service.name,
                                        name: `${group.name}/${service.name}`,
                                      })
                                    : composeAction(group, 'logs', [service.name])
                                }
                              >
                                <IconFileText size={13} />
                              </IconButton>
                              {serviceContainer && service.state !== 'running' && (
                                <IconButton
                                  title="Start service container"
                                  loading={serviceBusy === 'start'}
                                  disabled={Boolean(serviceBusy) && serviceBusy !== 'start'}
                                  onClick={() => containerAction(serviceContainer, 'start')}
                                >
                                  <IconPlayerPlay size={13} />
                                </IconButton>
                              )}
                              {serviceContainer && service.state === 'running' && (
                                <IconButton
                                  title="Stop service container"
                                  loading={serviceBusy === 'stop'}
                                  disabled={Boolean(serviceBusy) && serviceBusy !== 'stop'}
                                  onClick={() => containerAction(serviceContainer, 'stop')}
                                >
                                  <IconPlayerStop size={13} />
                                </IconButton>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Section>

          <Section
            title="Images"
            icon={<IconDatabase size={14} />}
            count={images.length}
            actions={
              <>
                <IconButton title="Pull Image" onClick={() => setModal({ type: 'pull' })}>
                  <IconPlus size={13} />
                </IconButton>
                <IconButton title="Build Image" onClick={() => setModal({ type: 'build' })}>
                  <IconHammer size={13} />
                </IconButton>
              </>
            }
          >
            {images.length > 0 && (
              <div className="ct-search">
                <IconSearch size={13} />
                <input
                  className="ct-search-input"
                  placeholder="Filter images"
                  value={imageFilter}
                  onChange={(event) => setImageFilter(event.target.value)}
                />
              </div>
            )}
            {images.length === 0 && <div className="ct-empty">No images available.</div>}
            {filteredImages.map((image) => {
              const expanded = expandedImages.has(image.id);
              const display = imageDisplay(image);
              const imageBusy = pendingOf(`image:${image.id}`);
              return (
                <div key={image.id} className={`ct-item${expanded ? ' expanded' : ''}`}>
                  <div className="ct-row" onClick={() => toggleSet(setExpandedImages, image.id)}>
                    <span className="ct-chevron">{expanded ? '▾' : '▸'}</span>
                    <IconDatabase size={14} className="ct-row-icon" />
                    <div className="ct-row-main">
                      <div className="ct-row-name" title={display}>
                        {display}
                      </div>
                      <div className="ct-row-sub">
                        {image.size} · {image.createdSince} · {image.shortId}
                      </div>
                    </div>
                    <div className="ct-row-actions">
                      <IconButton
                        title="Run container"
                        disabled={Boolean(imageBusy)}
                        onClick={() => setModal({ type: 'run', image: display })}
                      >
                        <IconPlayerPlay size={14} />
                      </IconButton>
                      <IconButton
                        title="Push"
                        disabled={Boolean(imageBusy)}
                        onClick={() => void run('imagePush', { ref: display })}
                      >
                        <IconUpload size={14} />
                      </IconButton>
                      <IconButton
                        title="Tag"
                        disabled={Boolean(imageBusy)}
                        onClick={() => setModal({ type: 'tag', source: display })}
                      >
                        <IconTag size={14} />
                      </IconButton>
                      <IconButton
                        title="Remove"
                        danger
                        loading={imageBusy === 'remove'}
                        disabled={Boolean(imageBusy) && imageBusy !== 'remove'}
                        onClick={() => void removeImage(image)}
                      >
                        <IconTrash size={14} />
                      </IconButton>
                    </div>
                  </div>
                  {expanded && (
                    <div className="ct-detail">
                      <div className="ct-meta">
                        <span><b>ID</b> {image.id}</span>
                        <span><b>Repository</b> {image.repository || '—'}</span>
                        <span><b>Tag</b> {image.tag || '—'}</span>
                      </div>
                      <div className="ct-detail-actions">
                        <ActionButton
                          label="Run"
                          primary
                          disabled={Boolean(imageBusy)}
                          icon={<IconPlayerPlay size={13} />}
                          onClick={() => setModal({ type: 'run', image: display })}
                        />
                        <ActionButton
                          label="Push"
                          disabled={Boolean(imageBusy)}
                          icon={<IconUpload size={13} />}
                          onClick={() => void run('imagePush', { ref: display })}
                        />
                        <ActionButton
                          label="Tag"
                          disabled={Boolean(imageBusy)}
                          icon={<IconTag size={13} />}
                          onClick={() => setModal({ type: 'tag', source: display })}
                        />
                        <ActionButton
                          label="Inspect"
                          disabled={Boolean(imageBusy)}
                          icon={<IconInfoCircle size={13} />}
                          onClick={() =>
                            void run('inspect', { kind: 'image', id: image.id, title: display })
                          }
                        />
                        <ActionButton
                          label="Deploy to Azure"
                          disabled={Boolean(imageBusy)}
                          icon={<IconCloudUpload size={13} />}
                          onClick={() => setModal({ type: 'deploy', image: display })}
                        />
                        <ActionButton
                          label="Remove"
                          danger
                          loading={imageBusy === 'remove'}
                          disabled={Boolean(imageBusy) && imageBusy !== 'remove'}
                          icon={<IconTrash size={13} />}
                          onClick={() => void removeImage(image)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Section>

          <Section
            title="Volumes"
            icon={<IconDatabase size={14} />}
            count={volumes.length}
            actions={
              <IconButton title="Create Volume" onClick={() => setModal({ type: 'create', kind: 'volume' })}>
                <IconPlus size={13} />
              </IconButton>
            }
          >
            {volumes.length === 0 && <div className="ct-empty">No volumes available.</div>}
            {volumes.map((volume) => {
              const volumeBusy = pendingOf(`volume:${volume.name}`);
              return (
              <div key={volume.name} className="ct-row static">
                <IconDatabase size={14} className="ct-row-icon" />
                <div className="ct-row-main">
                  <div className="ct-row-name" title={volume.name}>{volume.name}</div>
                  <div className="ct-row-sub">
                    {volume.driver} · {volume.scope}
                  </div>
                </div>
                <div className="ct-row-actions">
                  <IconButton
                    title="Inspect volume"
                    disabled={Boolean(volumeBusy)}
                    onClick={() =>
                      void run('inspect', { kind: 'volume', id: volume.name, title: volume.name })
                    }
                  >
                    <IconInfoCircle size={14} />
                  </IconButton>
                  <IconButton
                    title="Remove volume"
                    danger
                    loading={volumeBusy === 'remove'}
                    disabled={Boolean(volumeBusy)}
                    onClick={() => void removeVolume(volume)}
                  >
                    <IconTrash size={14} />
                  </IconButton>
                </div>
              </div>
              );
            })}
          </Section>

          <Section
            title="Networks"
            icon={<IconNetwork size={14} />}
            count={networks.length}
            actions={
              <IconButton title="Create Network" onClick={() => setModal({ type: 'create', kind: 'network' })}>
                <IconPlus size={13} />
              </IconButton>
            }
          >
            {networks.length === 0 && <div className="ct-empty">No networks available.</div>}
            {networks.map((network) => {
              const networkBusy = pendingOf(`network:${network.id}`);
              return (
              <div key={network.id} className="ct-row static">
                <IconNetwork size={14} className="ct-row-icon" />
                <div className="ct-row-main">
                  <div className="ct-row-name" title={network.name}>{network.name}</div>
                  <div className="ct-row-sub">
                    {network.driver} · {network.scope}
                    {network.internal ? ' · internal' : ''}
                    {network.ipv6 ? ' · ipv6' : ''}
                  </div>
                </div>
                <div className="ct-row-actions">
                  <IconButton
                    title="Inspect network"
                    disabled={Boolean(networkBusy)}
                    onClick={() =>
                      void run('inspect', { kind: 'network', id: network.id, title: network.name })
                    }
                  >
                    <IconInfoCircle size={14} />
                  </IconButton>
                  <IconButton
                    title="Remove network"
                    danger
                    loading={networkBusy === 'remove'}
                    disabled={Boolean(networkBusy)}
                    onClick={() => void removeNetwork(network)}
                  >
                    <IconTrash size={14} />
                  </IconButton>
                </div>
              </div>
              );
            })}
          </Section>

          <Section title="Registries" icon={<IconCloud size={14} />} count={registries.length}>
            {registries.map((registry) => (
              <RegistryCard
                key={registry.id}
                registry={registry}
                expanded={expandedRegistries.has(registry.id)}
                onToggle={() => toggleSet(setExpandedRegistries, registry.id)}
                run={run}
                confirm={confirm}
                addToast={addToast}
                onLogin={() => setModal({ type: 'login', registry })}
                onDelete={() =>
                  setModal({
                    type: 'deleteRemote',
                    provider: registry.provider === 'acr' ? 'acr' : 'dockerhub',
                    registryId: registry.id,
                  })
                }
              />
            ))}
          </Section>
        </div>
      )}

      <footer className="ct-footer">
        <span>
          {snapshotData?.runtime.orchestratorCommand ?? ''} · refreshed {formatTime(snapshotData?.refreshedAt)}
        </span>
      </footer>

      <Toasts toasts={toasts} onDismiss={dismissToast} />

      {modal?.type === 'confirm' && (
        <Modal title={modal.title} onClose={() => modal.resolve(false)}>
          <p className="ct-modal-text">{modal.message}</p>
          <div className="ct-modal-actions">
            <button type="button" className="ct-btn" onClick={() => modal.resolve(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={`ct-btn ${modal.danger ? 'danger' : 'primary'}`}
              onClick={() => modal.resolve(true)}
            >
              {modal.confirmLabel}
            </button>
          </div>
        </Modal>
      )}

      {modal?.type === 'run' && (
        <RunContainerModal
          initialImage={modal.image ?? ''}
          onClose={() => setModal(null)}
          onSubmit={(options) => {
            setModal(null);
            void run('runContainer', { options });
          }}
        />
      )}

      {modal?.type === 'pull' && (
        <PullImageModal
          initialRef={modal.ref ?? ''}
          onClose={() => setModal(null)}
          onSubmit={(ref) => {
            setModal(null);
            void run('imagePull', { ref });
          }}
        />
      )}

      {modal?.type === 'build' && (
        <BuildImageModal
          onClose={() => setModal(null)}
          onSubmit={(payload) => {
            setModal(null);
            void run('imageBuild', payload);
          }}
        />
      )}

      {modal?.type === 'tag' && (
        <TagImageModal
          source={modal.source}
          onClose={() => setModal(null)}
          onSubmit={(target) => {
            setModal(null);
            void run('imageTag', { source: modal.source, target });
          }}
        />
      )}

      {modal?.type === 'create' && (
        <CreateResourceModal
          kind={modal.kind}
          onClose={() => setModal(null)}
          onSubmit={(payload) => {
            setModal(null);
            if (modal.kind === 'volume') {
              void run('volumeCreate', { name: payload.name, driver: payload.driver || undefined });
            } else {
              void run('networkCreate', { name: payload.name, driver: payload.driver || undefined });
            }
          }}
        />
      )}

      {modal?.type === 'prune' && (
        <PruneModal
          onClose={() => setModal(null)}
          onSubmit={(payload) => {
            setModal(null);
            void run('prune', payload);
          }}
        />
      )}

      {modal?.type === 'composeSelect' && (
        <ComposeSelectModal
          group={modal.group}
          onClose={() => setModal(null)}
          onSubmit={(services) => {
            setModal(null);
            composeAction(modal.group, 'up', services);
          }}
        />
      )}

      {modal?.type === 'login' && (
        <LoginModal
          registry={modal.registry}
          onClose={() => setModal(null)}
          onSubmit={(payload) => {
            setModal(null);
            void run('registryLogin', payload);
          }}
        />
      )}

      {modal?.type === 'deleteRemote' && (
        <DeleteRemoteModal
          provider={modal.provider}
          registryId={modal.registryId}
          initialImage={modal.image}
          onClose={() => setModal(null)}
          onSubmit={(payload) => {
            setModal(null);
            void run('registryDelete', payload);
          }}
        />
      )}

      {modal?.type === 'deploy' && (
        <DeployAzureModal
          initialImage={modal.image ?? ''}
          onClose={() => setModal(null)}
          onSubmit={(image, app) => {
            setModal(null);
            void run('deployToAzure', { image, app });
          }}
        />
      )}
    </div>
  );
}

function RunContainerModal(props: {
  initialImage: string;
  onClose: () => void;
  onSubmit: (options: Record<string, unknown>) => void;
}) {
  const [image, setImage] = useState(props.initialImage);
  const [name, setName] = useState('');
  const [ports, setPorts] = useState('');
  const [env, setEnv] = useState('');
  const [command, setCommand] = useState('');

  const submit = () => {
    const trimmed = image.trim();
    if (!trimmed) return;
    props.onSubmit({
      image: trimmed,
      name: name.trim() || undefined,
      ports: parsePortsSpec(ports),
      env: env
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
      command: command.split(/\s+/).filter(Boolean),
      detach: true,
    });
  };

  return (
    <Modal
      title="Run Container"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button type="button" className="ct-btn primary" disabled={!image.trim()} onClick={submit}>
            Run
          </button>
        </>
      }
    >
      <Field label="Image" value={image} onChange={setImage} placeholder="nginx:alpine" />
      <Field label="Container name" value={name} onChange={setName} placeholder="optional" />
      <Field
        label="Ports"
        value={ports}
        onChange={setPorts}
        placeholder="8080:80, 8443:443"
        hint="Comma separated host:container mappings"
      />
      <Field
        label="Environment"
        value={env}
        onChange={setEnv}
        placeholder="NODE_ENV=development,DEBUG=1"
      />
      <Field label="Command" value={command} onChange={setCommand} placeholder="optional override" />
    </Modal>
  );
}

function PullImageModal(props: {
  initialRef: string;
  onClose: () => void;
  onSubmit: (ref: string) => void;
}) {
  const [ref, setRef] = useState(props.initialRef);
  return (
    <Modal
      title="Pull Image"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={!ref.trim()}
            onClick={() => props.onSubmit(ref.trim())}
          >
            Pull
          </button>
        </>
      }
    >
      <Field
        label="Image reference"
        value={ref}
        onChange={setRef}
        placeholder="nginx:alpine"
        hint="Output is streamed to a panel"
      />
    </Modal>
  );
}

function BuildImageModal(props: {
  onClose: () => void;
  onSubmit: (payload: { tag: string; dockerfile?: string; context?: string }) => void;
}) {
  const [tag, setTag] = useState('app:latest');
  const [dockerfile, setDockerfile] = useState('Dockerfile');
  const [context, setContext] = useState('.');
  return (
    <Modal
      title="Build Image"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={!tag.trim()}
            onClick={() =>
              props.onSubmit({
                tag: tag.trim(),
                dockerfile: dockerfile.trim() || undefined,
                context: context.trim() || undefined,
              })
            }
          >
            Build
          </button>
        </>
      }
    >
      <Field label="Tag" value={tag} onChange={setTag} placeholder="myapp:latest" />
      <Field label="Dockerfile" value={dockerfile} onChange={setDockerfile} placeholder="Dockerfile" />
      <Field label="Build context" value={context} onChange={setContext} placeholder="." />
    </Modal>
  );
}

function TagImageModal(props: {
  source: string;
  onClose: () => void;
  onSubmit: (target: string) => void;
}) {
  const [target, setTarget] = useState(props.source);
  return (
    <Modal
      title="Tag Image"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={!target.trim() || target.trim() === props.source}
            onClick={() => props.onSubmit(target.trim())}
          >
            Tag
          </button>
        </>
      }
    >
      <p className="ct-modal-text">
        Source: <code>{props.source}</code>
      </p>
      <Field label="New tag" value={target} onChange={setTarget} placeholder="registry.example.com/app:1.0" />
    </Modal>
  );
}

function CreateResourceModal(props: {
  kind: 'volume' | 'network';
  onClose: () => void;
  onSubmit: (payload: { name: string; driver?: string }) => void;
}) {
  const [name, setName] = useState('');
  const [driver, setDriver] = useState(props.kind === 'volume' ? 'local' : 'bridge');
  const drivers = props.kind === 'volume' ? ['local', 'nfs', 'tmpfs'] : ['bridge', 'host', 'overlay', 'macvlan', 'none'];
  return (
    <Modal
      title={props.kind === 'volume' ? 'Create Volume' : 'Create Network'}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={!name.trim()}
            onClick={() => props.onSubmit({ name: name.trim(), driver })}
          >
            Create
          </button>
        </>
      }
    >
      <Field label="Name" value={name} onChange={setName} placeholder={props.kind === 'volume' ? 'my-data' : 'my-net'} />
      <label className="ct-field">
        <span className="ct-field-label">Driver</span>
        <select className="ct-input" value={driver} onChange={(event) => setDriver(event.target.value)}>
          {drivers.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
    </Modal>
  );
}

function PruneModal(props: {
  onClose: () => void;
  onSubmit: (payload: { scope: string; all?: boolean; volumes?: boolean }) => void;
}) {
  const [scope, setScope] = useState<'system' | 'container' | 'image' | 'volume' | 'network'>('system');
  const [pruneVolumes, setPruneVolumes] = useState(false);
  const [allImages, setAllImages] = useState(true);
  return (
    <Modal
      title="Prune Resources"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn danger"
            onClick={() =>
              props.onSubmit({
                scope,
                all: scope === 'image' ? allImages : undefined,
                volumes: scope === 'system' ? pruneVolumes : undefined,
              })
            }
          >
            Prune
          </button>
        </>
      }
    >
      <label className="ct-field">
        <span className="ct-field-label">What to prune</span>
        <select
          className="ct-input"
          value={scope}
          onChange={(event) => setScope(event.target.value as typeof scope)}
        >
          <option value="system">System (stopped containers, unused networks, dangling images)</option>
          <option value="container">Stopped containers</option>
          <option value="image">Unused images</option>
          <option value="volume">Unused volumes</option>
          <option value="network">Unused networks</option>
        </select>
      </label>
      {scope === 'system' && (
        <label className="ct-check">
          <input
            type="checkbox"
            checked={pruneVolumes}
            onChange={(event) => setPruneVolumes(event.target.checked)}
          />
          <span>Also prune unused volumes (data will be lost)</span>
        </label>
      )}
      {scope === 'image' && (
        <label className="ct-check">
          <input
            type="checkbox"
            checked={allImages}
            onChange={(event) => setAllImages(event.target.checked)}
          />
          <span>Remove all unused images, not just dangling ones</span>
        </label>
      )}
    </Modal>
  );
}

function ComposeSelectModal(props: {
  group: ComposeGroupInfo;
  onClose: () => void;
  onSubmit: (services: string[]) => void;
}) {
  const configKey = props.group.configFiles.join('\0');
  const [services, setServices] = useState<string[]>(props.group.services.map((service) => service.name));
  const [selected, setSelected] = useState<Set<string>>(new Set(services));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fallback = props.group.services.map((service) => service.name);
    if (props.group.configFiles.length === 0) {
      setServices(fallback);
      setSelected(new Set(fallback));
      return;
    }
    setLoading(true);
    request<string[]>('composeServices', { configFiles: props.group.configFiles })
      .then((list) => {
        if (cancelled) return;
        const resolved = list && list.length > 0 ? list : fallback;
        setServices(resolved);
        setSelected(new Set(resolved));
      })
      .catch((err) => {
        if (cancelled) return;
        setServices(fallback);
        setSelected(new Set(fallback));
        if (fallback.length === 0) setError(errorText(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.group.name, configKey]);

  const toggle = (service: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(service)) next.delete(service);
      else next.add(service);
      return next;
    });
  };

  return (
    <Modal
      title={`Compose Up - Select Services (${props.group.name})`}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={selected.size === 0}
            onClick={() => props.onSubmit(services.filter((service) => selected.has(service)))}
          >
            Up ({selected.size})
          </button>
        </>
      }
    >
      {loading && <p className="ct-modal-text">Loading services...</p>}
      {error && <p className="ct-modal-text error">{error}</p>}
      {!loading && services.length === 0 && (
        <p className="ct-modal-text">No services were found for this Compose project.</p>
      )}
      {services.length > 0 && (
        <>
          <div className="ct-inline-actions">
            <button type="button" className="ct-btn" onClick={() => setSelected(new Set(services))}>
              Select all
            </button>
            <button type="button" className="ct-btn" onClick={() => setSelected(new Set())}>
              Clear
            </button>
          </div>
          <div className="ct-check-list">
            {services.map((service) => (
              <label key={service} className="ct-check">
                <input
                  type="checkbox"
                  checked={selected.has(service)}
                  onChange={() => toggle(service)}
                />
                <span>{service}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

function LoginModal(props: {
  registry: RegistryInfo;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const isAcr = props.registry.provider === 'acr';
  return (
    <Modal
      title={`Log in to ${props.registry.name}`}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={!isAcr && (!username.trim() || !password)}
            onClick={() =>
              props.onSubmit({
                registry: props.registry.id,
                provider: props.registry.provider,
                username: isAcr ? '' : username.trim(),
                password: isAcr ? '' : password,
              })
            }
          >
            {isAcr ? 'Run az acr login' : 'Log in'}
          </button>
        </>
      }
    >
      <p className="ct-modal-text">
        Registry: <code>{props.registry.id}</code>
      </p>
      {isAcr ? (
        <p className="ct-modal-text">
          Azure Container Registry uses the Azure CLI session. Make sure you are signed in with <code>az login</code>.
        </p>
      ) : (
        <>
          <Field label="Username" value={username} onChange={setUsername} />
          <Field label="Password or access token" value={password} onChange={setPassword} type="password" />
          <p className="ct-field-hint">Credentials are passed to the container CLI via stdin and are not stored by the extension.</p>
        </>
      )}
    </Modal>
  );
}

function DeleteRemoteModal(props: {
  provider: 'dockerhub' | 'acr';
  registryId?: string;
  initialImage?: string;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const [registry, setRegistry] = useState(props.registryId ?? '');
  const [image, setImage] = useState(props.initialImage ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const isHub = props.provider === 'dockerhub';
  return (
    <Modal
      title={isHub ? 'Delete Docker Hub Repository' : 'Delete ACR Image'}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn danger"
            disabled={!image.trim() || (!isHub && !registry.trim()) || (isHub && (!username.trim() || !password))}
            onClick={() =>
              props.onSubmit({
                provider: props.provider,
                registry: isHub ? 'dockerhub' : registry.trim(),
                image: image.trim(),
                username: isHub ? username.trim() : undefined,
                password: isHub ? password : undefined,
              })
            }
          >
            Delete
          </button>
        </>
      }
    >
      {!isHub && (
        <Field
          label="ACR login server"
          value={registry}
          onChange={setRegistry}
          placeholder="myregistry.azurecr.io"
        />
      )}
      <Field
        label={isHub ? 'Repository (namespace/name)' : 'Repository or repository:tag'}
        value={image}
        onChange={setImage}
        placeholder={isHub ? 'myuser/myimage' : 'myrepo:latest'}
      />
      {isHub && (
        <>
          <Field label="Docker Hub username" value={username} onChange={setUsername} />
          <Field label="Password or access token" value={password} onChange={setPassword} type="password" />
        </>
      )}
    </Modal>
  );
}

function DeployAzureModal(props: {
  initialImage: string;
  onClose: () => void;
  onSubmit: (image: string, app: AzureWebApp) => void;
}) {
  const [image, setImage] = useState(props.initialImage);
  const [apps, setApps] = useState<AzureWebApp[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    request<AzureWebApp[]>('listAzureApps')
      .then((list) => {
        setApps(list);
        if (list.length > 0) setSelected(`${list[0].resourceGroup}/${list[0].name}`);
      })
      .catch((err) => setError(errorText(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const chosen = apps.find((app) => `${app.resourceGroup}/${app.name}` === selected);
  return (
    <Modal
      title="Deploy to Azure App Service"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="ct-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ct-btn primary"
            disabled={!image.trim() || !chosen}
            onClick={() => chosen && props.onSubmit(image.trim(), chosen)}
          >
            Deploy
          </button>
        </>
      }
    >
      <Field label="Image" value={image} onChange={setImage} placeholder="myregistry.azurecr.io/app:latest" />
      <label className="ct-field">
        <span className="ct-field-label">App Service</span>
        {loading ? (
          <span className="ct-field-hint">Loading Azure web apps...</span>
        ) : error ? (
          <div className="ct-field-hint error">
            {error}{' '}
            <button type="button" className="ct-btn" onClick={load}>
              Retry
            </button>
          </div>
        ) : apps.length === 0 ? (
          <span className="ct-field-hint">No web apps found. Sign in with az login first.</span>
        ) : (
          <select className="ct-input" value={selected} onChange={(event) => setSelected(event.target.value)}>
            {apps.map((app) => (
              <option key={`${app.resourceGroup}/${app.name}`} value={`${app.resourceGroup}/${app.name}`}>
                {app.name} ({app.resourceGroup})
              </option>
            ))}
          </select>
        )}
      </label>
    </Modal>
  );
}

function RegistryCard(props: {
  registry: RegistryInfo;
  expanded: boolean;
  onToggle: () => void;
  run: (method: string, args?: Record<string, unknown>) => Promise<any>;
  confirm: (title: string, message: string, confirmLabel: string, danger?: boolean) => Promise<boolean>;
  addToast: (kind: ToastItem['kind'], message: string) => void;
  onLogin: () => void;
  onDelete: () => void;
}) {
  const { registry } = props;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DockerHubResult[] | null>(null);
  const [tagTarget, setTagTarget] = useState<string | null>(null);
  const [tags, setTags] = useState<RegistryTag[] | null>(null);
  const [repos, setRepos] = useState<string[] | null>(null);
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadHubTags = async (image: string) => {
    setTagTarget(image);
    setTags(null);
    setLoading(true);
    try {
      setTags(await request<RegistryTag[]>('hubTags', { image }));
    } catch (error) {
      props.addToast('error', errorText(error));
    } finally {
      setLoading(false);
    }
  };

  const search = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setResults(null);
    try {
      setResults(await request<DockerHubResult[]>('searchHub', { query: query.trim() }));
    } catch (error) {
      props.addToast('error', errorText(error));
    } finally {
      setLoading(false);
    }
  };

  const loadRepos = async () => {
    setLoading(true);
    try {
      setRepos(await request<string[]>('acrRepositories', { registry: registry.id }));
    } catch (error) {
      props.addToast('error', errorText(error));
    } finally {
      setLoading(false);
    }
  };

  const loadAcrTags = async (repo: string) => {
    setSelectedRepo(repo);
    setTags(null);
    setLoading(true);
    try {
      setTags(await request<RegistryTag[]>('acrTags', { registry: registry.id, repository: repo }));
    } catch (error) {
      props.addToast('error', errorText(error));
    } finally {
      setLoading(false);
    }
  };

  const tagRows = tags?.map((tag) => (
    <div key={tag.name} className="ct-tag-row">
      <span className="ct-tag-name">{tag.name}</span>
      <span className="ct-tag-meta">
        {tag.size ? `${Math.round(tag.size / 1024 / 1024)} MB` : ''}
      </span>
      <IconButton
        title="Pull tag"
        onClick={() =>
          void props.run('imagePull', {
            ref:
              registry.provider === 'acr'
                ? `${registry.id}/${tagTarget ?? selectedRepo}:${tag.name}`
                : `${tagTarget}:${tag.name}`,
          })
        }
      >
        <IconPlayerPlay size={13} />
      </IconButton>
      <IconButton
        title="Push local image with this tag"
        onClick={() =>
          void props.run('imagePush', {
            ref:
              registry.provider === 'acr'
                ? `${registry.id}/${tagTarget ?? selectedRepo}:${tag.name}`
                : `${tagTarget}:${tag.name}`,
          })
        }
      >
        <IconUpload size={13} />
      </IconButton>
      {registry.provider === 'acr' && (
        <IconButton
          title="Delete tag from registry"
          danger
          onClick={async () => {
            const reference = `${selectedRepo}:${tag.name}`;
            const ok = await props.confirm(
              'Delete ACR tag',
              `Delete ${reference} from ${registry.id}?`,
              'Delete'
            );
            if (ok) {
              void props.run('registryDelete', {
                provider: 'acr',
                registry: registry.id,
                image: reference,
              });
              setTags((current) => current?.filter((item) => item.name !== tag.name) ?? null);
            }
          }}
        >
          <IconTrash size={13} />
        </IconButton>
      )}
    </div>
  ));

  return (
    <div className={`ct-item registry${props.expanded ? ' expanded' : ''}`}>
      <div className="ct-row" onClick={props.onToggle}>
        <span className="ct-chevron">{props.expanded ? '▾' : '▸'}</span>
        <IconCloud size={14} className="ct-row-icon" />
        <div className="ct-row-main">
          <div className="ct-row-name">
            {registry.name}
            <span className="ct-badge">{registry.provider === 'dockerhub' ? 'Docker Hub' : registry.provider === 'acr' ? 'ACR' : 'Registry'}</span>
          </div>
          <div className="ct-row-sub">{registry.id}</div>
        </div>
        <div className="ct-row-actions">
          <IconButton title="Log in" onClick={props.onLogin}>
            <IconLogin size={14} />
          </IconButton>
          <IconButton
            title="Log out"
            onClick={() => void props.run('registryLogout', { registry: registry.id })}
          >
            <IconLogout size={14} />
          </IconButton>
        </div>
      </div>
      {props.expanded && (
        <div className="ct-detail">
          {registry.provider === 'dockerhub' && (
            <>
              <div className="ct-inline-actions">
                <input
                  className="ct-input"
                  placeholder="Search Docker Hub images"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void search();
                  }}
                />
                <button type="button" className="ct-btn primary" onClick={() => void search()}>
                  <IconSearch size={13} />
                  <span>Search</span>
                </button>
                <button type="button" className="ct-btn" onClick={props.onDelete}>
                  Delete remote
                </button>
              </div>
              {loading && <div className="ct-hint">Loading...</div>}
              {results && results.length === 0 && <div className="ct-hint">No results.</div>}
              {results?.map((result) => (
                <div
                  key={result.repoName}
                  className={`ct-search-result${tagTarget === result.repoName ? ' active' : ''}`}
                  onClick={() => void loadHubTags(result.repoName)}
                >
                  <div className="ct-search-result-head">
                    <span className="ct-search-result-name">{result.repoName}</span>
                    {result.official && <span className="ct-badge official">Official</span>}
                    <span className="ct-search-result-stats">★ {result.stars} · {result.pulls} pulls</span>
                  </div>
                  {result.description && <div className="ct-search-result-desc">{result.description}</div>}
                </div>
              ))}
              {tagTarget && (
                <div className="ct-tags">
                  <div className="ct-tags-title">Tags for {tagTarget}</div>
                  {!tags && !loading && <div className="ct-hint">No tags loaded.</div>}
                  {tags && tags.length === 0 && <div className="ct-hint">No tags found.</div>}
                  {tagRows}
                </div>
              )}
            </>
          )}

          {registry.provider === 'acr' && (
            <>
              <div className="ct-inline-actions">
                <button type="button" className="ct-btn primary" onClick={props.onLogin}>
                  Login (az acr login)
                </button>
                <button type="button" className="ct-btn" onClick={() => void loadRepos()}>
                  Load repositories
                </button>
                <button type="button" className="ct-btn" onClick={props.onDelete}>
                  Delete image
                </button>
              </div>
              {loading && <div className="ct-hint">Loading...</div>}
              {repos && repos.length === 0 && <div className="ct-hint">No repositories found.</div>}
              {repos?.map((repo) => (
                <div
                  key={repo}
                  className={`ct-search-result${selectedRepo === repo ? ' active' : ''}`}
                  onClick={() => void loadAcrTags(repo)}
                >
                  <div className="ct-search-result-head">
                    <span className="ct-search-result-name">{repo}</span>
                  </div>
                </div>
              ))}
              {selectedRepo && (
                <div className="ct-tags">
                  <div className="ct-tags-title">
                    Tags for {selectedRepo}
                    <button
                      type="button"
                      className="ct-btn"
                      onClick={() => {
                        setSelectedRepo(null);
                        setTags(null);
                      }}
                    >
                      Back
                    </button>
                  </div>
                  {!tags && !loading && <div className="ct-hint">No tags loaded.</div>}
                  {tags && tags.length === 0 && <div className="ct-hint">No tags found.</div>}
                  {tagRows}
                </div>
              )}
            </>
          )}

          {registry.provider === 'generic' && (
            <div className="ct-inline-actions">
              <button type="button" className="ct-btn primary" onClick={props.onLogin}>
                Log in
              </button>
              <button
                type="button"
                className="ct-btn"
                onClick={() => void props.run('registryLogout', { registry: registry.id })}
              >
                Log out
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
