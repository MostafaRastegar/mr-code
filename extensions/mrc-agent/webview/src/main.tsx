import { createRoot } from 'react-dom/client';
import './styles/fonts.css';
import './styles/theme.css';
import './styles/webview.css';
import AgentView from './components/AgentView';
import AgentCenter from './components/AgentCenter';
import DiffViewerOverlay from './components/DiffViewerOverlay';
import ToastOverlay from './components/ToastOverlay';
import { bootstrapConfig, listenHost, postReady, request } from './vscode';
import { applyHostSettings } from './lib/settings-store';
import { workspaceStore } from './stores/workspace';
import { editorStore } from './stores/editor';
import {
  abortCurrentSession,
  createSession,
  ensureAgent,
  initializeAgent,
  refreshCatalogs,
  refreshSessions,
} from './lib/agent/controller';

function applyHostConfig(config: {
  workspaceRoot?: string | null;
  binaryPath?: string;
  readPermissionPolicy?: string;
  autoApprove?: Record<string, boolean>;
  isolateAgentProfiles?: boolean;
  agentProfiles?: Record<string, unknown>;
}): void {
  applyHostSettings({
    binaryPath: config.binaryPath ?? '',
    readPermissionPolicy: config.readPermissionPolicy ?? 'ask',
    autoApprove: config.autoApprove,
    isolateAgentProfiles: config.isolateAgentProfiles,
    agentProfiles: config.agentProfiles,
  });
  workspaceStore.set({
    rootPath: config.workspaceRoot ?? null,
  });
}

applyHostConfig(bootstrapConfig.host);
if (bootstrapConfig.kind === 'center') {
  document.documentElement.classList.add('webview-center');
}

listenHost<{
  workspaceRoot?: string | null;
  binaryPath?: string;
  readPermissionPolicy?: string;
  autoApprove?: Record<string, boolean>;
  isolateAgentProfiles?: boolean;
  agentProfiles?: Record<string, unknown>;
}>(
  'host/config',
  (config) => {
    applyHostConfig(config ?? {});
  }
);

listenHost<{ dirtyPaths?: string[]; openPaths?: string[] }>('host/editors', (payload) => {
  editorStore.syncEditors(payload?.dirtyPaths ?? [], payload?.openPaths ?? []);
});

listenHost<{ action?: string }>('host/action', (payload) => {
  const action = payload?.action;
  if (action === 'new-session') {
    void ensureAgent().then(() => createSession());
  } else if (action === 'abort') {
    void abortCurrentSession();
  } else if (action === 'refresh') {
    void refreshSessions();
    void refreshCatalogs();
  }
});

listenHost<{ tab?: string }>('host/center-tab', (payload) => {
  window.dispatchEvent(
    new CustomEvent('mrcode://center-tab', { detail: { tab: payload?.tab ?? 'overview' } })
  );
});

window.addEventListener('openSettings', () => {
  void request('host_open_settings').catch(() => {});
});

window.addEventListener('openOpenCodeCenter', (event) => {
  const tab = (event as CustomEvent<{ tab?: string }>).detail?.tab ?? 'overview';
  void request('host_open_center', { tab }).catch(() => {});
});

function syncHostConfig(attempt = 0): void {
  void request<{
    workspaceRoot?: string | null;
    binaryPath?: string;
    readPermissionPolicy?: string;
    autoApprove?: Record<string, boolean>;
    isolateAgentProfiles?: boolean;
    agentProfiles?: Record<string, unknown>;
  }>('host_get_config')
    .then((config) => {
      if (!config || typeof config !== 'object') return;
      const nextRoot = config.workspaceRoot ?? null;
      const currentRoot = workspaceStore.getState().rootPath;
      if (nextRoot || !currentRoot) applyHostConfig(config);
      else
        applyHostSettings({
          binaryPath: config.binaryPath ?? '',
          readPermissionPolicy: config.readPermissionPolicy ?? 'ask',
          autoApprove: config.autoApprove,
          isolateAgentProfiles: config.isolateAgentProfiles,
          agentProfiles: config.agentProfiles,
        });
      if (!nextRoot && !currentRoot && attempt < 5) {
        setTimeout(() => syncHostConfig(attempt + 1), 400 * (attempt + 1));
      }
    })
    .catch(() => {
      if (attempt < 5) setTimeout(() => syncHostConfig(attempt + 1), 400 * (attempt + 1));
    });
}

postReady();
void initializeAgent();
void ensureAgent();
syncHostConfig();

function App() {
  if (bootstrapConfig.kind === 'center') {
    return (
      <>
        <AgentCenter
          visible
          initialTab={bootstrapConfig.tab}
          onClose={() => {
            void request('host_close_center').catch(() => {});
          }}
        />
        <DiffViewerOverlay />
        <ToastOverlay />
      </>
    );
  }
  return (
    <>
      <AgentView initialFullscreen={Boolean(bootstrapConfig.fullscreen)} />
      <DiffViewerOverlay />
      <ToastOverlay />
    </>
  );
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<App />);
}
