'use client';

import { useEffect, useState } from 'react';
import { IconPlugConnected, IconServer, IconX } from '@tabler/icons-react';
import { useStoreValue } from '../lib/hooks';
import {
  remoteStore,
  connectRemote,
  disconnectRemote,
  setRemoteWorkspaceRoot,
} from '../lib/browser/remote';
import { hideRemoteDialog, remoteDialogVisible } from '../stores/remoteDialog';
import { openWorkspaceFolder } from '../stores/session';
import { invoke, isTauriRuntime } from '../lib/tauri';
import { get } from '../lib/store';
import { workspaceStore } from '../stores/workspace';
import { editorStore } from '../stores/editor';
import { pushEscapeLayer } from '../lib/escape-stack';
import './RemoteDialog.css';

type ConnectMode = 'url' | 'ssh';

interface SshTunnelInfo {
  id: string;
  local_port: number;
  local_url: string;
  target: string;
  remote_port: number;
  status: string;
}

export default function RemoteDialog() {
  const visible = useStoreValue(remoteDialogVisible);
  const remote = useStoreValue(remoteStore);
  const [mode, setMode] = useState<ConnectMode>('url');
  const [url, setUrl] = useState(remote.url || 'http://127.0.0.1:7331');
  const [token, setToken] = useState(remote.token || '');
  const [folderPath, setFolderPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sshHost, setSshHost] = useState('');
  const [sshUser, setSshUser] = useState('');
  const [sshPort, setSshPort] = useState('');
  const [sshIdentity, setSshIdentity] = useState('');
  const [sshRemotePort, setSshRemotePort] = useState('7331');
  const [sshServerCommand, setSshServerCommand] = useState('');
  const [activeTunnel, setActiveTunnel] = useState<SshTunnelInfo | null>(null);
  const desktop = isTauriRuntime();

  useEffect(() => {
    if (!visible) return;
    setUrl(remote.url || 'http://127.0.0.1:7331');
    setToken(remote.token || '');
    setError(null);
  }, [visible, remote.url, remote.token]);

  useEffect(() => {
    if (!visible || folderPath) return;
    const defaultPath = remote.serverInfo?.cwd || remote.serverInfo?.home || '';
    if (defaultPath) setFolderPath(defaultPath);
  }, [visible, remote.serverInfo, folderPath]);

  useEffect(() => {
    if (!visible) return;
    return pushEscapeLayer(() => hideRemoteDialog());
  }, [visible]);

  if (!visible) return null;

  async function handleConnectUrl() {
    setBusy(true);
    setError(null);
    try {
      const state = await connectRemote(url, token);
      if (!folderPath) {
        setFolderPath(state.serverInfo?.cwd || state.serverInfo?.home || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectSsh() {
    if (!desktop) {
      setError('SSH tunnel is available in the desktop app. In browser mode, use a direct server URL.');
      return;
    }
    const host = sshHost.trim();
    if (!host) {
      setError('SSH host is required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const tunnel = await invoke<SshTunnelInfo>('remote_start_ssh_tunnel', {
        options: {
          host,
          user: sshUser.trim() || null,
          sshPort: sshPort.trim() ? Number(sshPort.trim()) : null,
          identityFile: sshIdentity.trim() || null,
          remotePort: sshRemotePort.trim() ? Number(sshRemotePort.trim()) : 7331,
          serverCommand: sshServerCommand.trim() || null,
        },
      });
      setActiveTunnel(tunnel);
      const state = await connectRemote(tunnel.local_url, token);
      if (!folderPath) {
        setFolderPath(state.serverInfo?.cwd || state.serverInfo?.home || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setError(null);
    try {
      const remoteRoot = get(remoteStore).remoteWorkspaceRoot;
      const wasRemoteWorkspace = Boolean(remoteRoot);

      disconnectRemote(true);

      if (wasRemoteWorkspace) {
        const tabs = [...get(editorStore).tabs];
        for (const tab of tabs) {
          const path = tab.path;
          if (
            remoteRoot &&
            (path === remoteRoot ||
              path.startsWith(remoteRoot + '/') ||
              path.startsWith(remoteRoot + '\\'))
          ) {
            editorStore.closeTab(tab.id, true);
          }
        }
        workspaceStore.clearWorkspace();
      }

      if (desktop) {
        const tunnelIds = new Set<string>();
        if (activeTunnel?.id) tunnelIds.add(activeTunnel.id);
        try {
          const tunnels = await invoke<SshTunnelInfo[]>('remote_list_ssh_tunnels');
          for (const tunnel of tunnels) tunnelIds.add(tunnel.id);
        } catch {
        }
        for (const tunnelId of tunnelIds) {
          try {
            await invoke('remote_stop_ssh_tunnel', { tunnelId });
          } catch {
          }
        }
        setActiveTunnel(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenFolder() {
    if (!remote.connected) {
      setError('Connect to a remote server first');
      return;
    }
    let target = folderPath.trim();
    if (!target) {
      setError('Enter a folder path on the server');
      return;
    }
    if (!target.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(target)) {
      const base = String(remote.serverInfo?.cwd || remote.serverInfo?.home || '').replace(/\/+$/, '');
      if (base) target = `${base}/${target}`;
    }
    setBusy(true);
    setError(null);
    try {
      setRemoteWorkspaceRoot(target);
      await openWorkspaceFolder(target);
      hideRemoteDialog();
    } catch (err) {
      setRemoteWorkspaceRoot(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="remote-overlay" onClick={hideRemoteDialog} role="presentation">
      <div
        className="remote-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Remote server"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="remote-header">
          <h2>
            <IconServer size={17} />
            Remote / SSH
          </h2>
          <button className="remote-close" onClick={hideRemoteDialog} aria-label="Close">
            <IconX size={17} />
          </button>
        </div>

        <div className="remote-body">
          <p className="remote-hint">
            Connect to a remote machine and work on its files like a local workspace. The remote
            machine must have <code>mrcode-server</code> running (or let SSH start it with a command).
            Terminal, Git, search, and Agent run on the remote.
          </p>

          <div className="remote-mode-switch">
            <button
              className={`remote-mode-btn${mode === 'url' ? ' active' : ''}`}
              onClick={() => setMode('url')}
              type="button"
            >
              Direct URL
            </button>
            <button
              className={`remote-mode-btn${mode === 'ssh' ? ' active' : ''}`}
              onClick={() => setMode('ssh')}
              type="button"
              disabled={!desktop}
              title={desktop ? 'Connect through SSH tunnel' : 'SSH tunnel is available in desktop app'}
            >
              SSH Tunnel
            </button>
          </div>

          {mode === 'url' && (
            <>
              <label className="remote-field">
                <span>Server URL</span>
                <input
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="http://127.0.0.1:7331"
                  disabled={busy}
                />
              </label>
              <label className="remote-field">
                <span>Access token (optional)</span>
                <input
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="MRCODE_SERVER_TOKEN"
                  type="password"
                  disabled={busy}
                />
              </label>
              <div className="remote-actions">
                <button className="remote-btn primary" onClick={() => void handleConnectUrl()} disabled={busy}>
                  <IconPlugConnected size={14} />
                  {remote.connecting || busy ? 'Connecting...' : 'Connect'}
                </button>
                {remote.url && (
                  <button className="remote-btn" onClick={() => void handleDisconnect()} disabled={busy}>
                    Disconnect
                  </button>
                )}
              </div>
            </>
          )}

          {mode === 'ssh' && (
            <>
              <div className="remote-grid">
                <label className="remote-field full">
                  <span>SSH host</span>
                  <input
                    value={sshHost}
                    onChange={(event) => setSshHost(event.target.value)}
                    placeholder="example.com or 192.168.1.10"
                    disabled={busy}
                  />
                </label>
                <label className="remote-field">
                  <span>User (optional)</span>
                  <input
                    value={sshUser}
                    onChange={(event) => setSshUser(event.target.value)}
                    placeholder="root"
                    disabled={busy}
                  />
                </label>
                <label className="remote-field">
                  <span>SSH port</span>
                  <input
                    value={sshPort}
                    onChange={(event) => setSshPort(event.target.value)}
                    placeholder="22"
                    disabled={busy}
                  />
                </label>
                <label className="remote-field full">
                  <span>Identity file (optional)</span>
                  <input
                    value={sshIdentity}
                    onChange={(event) => setSshIdentity(event.target.value)}
                    placeholder="~/.ssh/id_ed25519"
                    disabled={busy}
                  />
                </label>
                <label className="remote-field">
                  <span>Remote mrcode-server port</span>
                  <input
                    value={sshRemotePort}
                    onChange={(event) => setSshRemotePort(event.target.value)}
                    placeholder="7331"
                    disabled={busy}
                  />
                </label>
                <label className="remote-field">
                  <span>Server token (optional)</span>
                  <input
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    placeholder="MRCODE_SERVER_TOKEN"
                    type="password"
                    disabled={busy}
                  />
                </label>
                <label className="remote-field full">
                  <span>Remote start command (optional)</span>
                  <input
                    value={sshServerCommand}
                    onChange={(event) => setSshServerCommand(event.target.value)}
                    placeholder="mrcode-server --host 127.0.0.1 --port 7331"
                    disabled={busy}
                  />
                </label>
              </div>
              <p className="remote-hint">
                Uses your local <code>ssh</code> client. Key-based auth or ssh-agent is recommended.
                For Docker, SSH to the Docker host or expose <code>mrcode-server</code> port and use Direct URL.
              </p>
              <div className="remote-actions">
                <button className="remote-btn primary" onClick={() => void handleConnectSsh()} disabled={busy}>
                  <IconPlugConnected size={14} />
                  {busy ? 'Connecting...' : 'Connect SSH'}
                </button>
                {(remote.connected || activeTunnel) && (
                  <button className="remote-btn" onClick={() => void handleDisconnect()} disabled={busy}>
                    Disconnect
                  </button>
                )}
              </div>
              {activeTunnel && (
                <div className="remote-info">
                  <span>Tunnel: {activeTunnel.target} -&gt; localhost:{activeTunnel.local_port}</span>
                </div>
              )}
            </>
          )}

          <div className="remote-actions">
            <span className={`remote-status ${remote.connected ? 'connected' : ''}`}>
              {remote.connected
                ? `Connected: ${remote.url}`
                : remote.connecting
                  ? 'Connecting...'
                  : remote.error || 'Not connected'}
            </span>
          </div>

          {error && <div className="remote-error">{error}</div>}
          {remote.error && remote.error !== error && <div className="remote-error">{remote.error}</div>}

          {remote.connected && (
            <div className="remote-section">
              <div className="remote-section-title">Remote Workspace</div>
              <label className="remote-field">
                <span>Server folder path</span>
                <input
                  value={folderPath}
                  onChange={(event) => setFolderPath(event.target.value)}
                  placeholder="/home/user/project"
                  disabled={busy}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void handleOpenFolder();
                  }}
                />
              </label>
              <div className="remote-actions">
                <button className="remote-btn primary" onClick={() => void handleOpenFolder()} disabled={busy}>
                  Open Remote Folder
                </button>
                {remote.serverInfo?.cwd && (
                  <button
                    className="remote-btn"
                    onClick={() => setFolderPath(remote.serverInfo?.cwd || '')}
                  >
                    Server CWD
                  </button>
                )}
                {remote.serverInfo?.home && (
                  <button
                    className="remote-btn"
                    onClick={() => setFolderPath(remote.serverInfo?.home || '')}
                  >
                    Home
                  </button>
                )}
              </div>
              {remote.serverInfo && (
                <div className="remote-info">
                  <span>Version: {remote.serverInfo.version}</span>
                  <span>CWD: {remote.serverInfo.cwd}</span>
                  {remote.remoteWorkspaceRoot && <span>Workspace: {remote.remoteWorkspaceRoot}</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
