'use client';

import { useEffect, useState } from 'react';
import { IconPlugConnected, IconServer, IconX } from '@tabler/icons-react';
import { useStoreValue } from '../lib/hooks';
import { remoteStore, connectRemote, disconnectRemote } from '../lib/browser/remote';
import { hideRemoteDialog, remoteDialogVisible } from '../stores/remoteDialog';
import { openWorkspaceFolder } from '../stores/session';
import './RemoteDialog.css';

export default function RemoteDialog() {
  const visible = useStoreValue(remoteDialogVisible);
  const remote = useStoreValue(remoteStore);
  const [url, setUrl] = useState(remote.url || 'http://127.0.0.1:7331');
  const [token, setToken] = useState(remote.token || '');
  const [folderPath, setFolderPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setUrl(remote.url || 'http://127.0.0.1:7331');
    setToken(remote.token || '');
    setError(null);
  }, [visible]);

  useEffect(() => {
    if (!visible || folderPath) return;
    const defaultPath = remote.serverInfo?.cwd || remote.serverInfo?.home || '';
    if (defaultPath) setFolderPath(defaultPath);
  }, [visible, remote.serverInfo, folderPath]);

  if (!visible) return null;

  async function handleConnect() {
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

  function handleDisconnect() {
    disconnectRemote(true);
    setError(null);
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
      await openWorkspaceFolder(target);
      hideRemoteDialog();
    } catch (err) {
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
            Remote Backend
          </h2>
          <button className="remote-close" onClick={hideRemoteDialog} aria-label="Close">
            <IconX size={17} />
          </button>
        </div>

        <div className="remote-body">
          <p className="remote-hint">
            Local files opened with the folder picker stay in your browser. Terminal, Git, Agent,
            and remote workspaces are provided by <code>mrcode-server</code>.
          </p>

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
            <button className="remote-btn primary" onClick={() => void handleConnect()} disabled={busy}>
              <IconPlugConnected size={14} />
              {remote.connecting || busy ? 'Connecting...' : 'Connect'}
            </button>
            {remote.url && (
              <button className="remote-btn" onClick={handleDisconnect} disabled={busy}>
                Disconnect
              </button>
            )}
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
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
