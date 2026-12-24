import { createRoot } from 'react-dom/client';
import './styles/fonts.css';
import './styles/theme.css';
import './styles/webview.css';
import AgentView from './components/AgentView';
import AgentCenter from './components/AgentCenter';
import DiffViewerOverlay from './components/DiffViewerOverlay';
import { bootstrapConfig, listenHost, postReady, request } from './vscode';
import { applyHostSettings } from './lib/settings-store';
import { workspaceStore } from './stores/workspace';
import { editorStore } from './stores/editor';
import { agentStore } from './stores/agent';
import { get } from './lib/store';
import {
  abortCurrentSession,
  createSession,
  ensureAgent,
  initializeAgent,
  refreshCatalogs,
  refreshSessions,
  setSelectedAgent,
} from './lib/agent/controller';

function applyHostConfig(config: {
  workspaceRoot?: string | null;
  binaryPath?: string;
  readPermissionPolicy?: string;
}): void {
  applyHostSettings({
    binaryPath: config.binaryPath ?? '',
    readPermissionPolicy: config.readPermissionPolicy ?? 'ask',
  });
  workspaceStore.set({
    rootPath: config.workspaceRoot ?? null,
  });
}

applyHostConfig(bootstrapConfig.host);
if (bootstrapConfig.kind === 'center') {
  document.documentElement.classList.add('webview-center');
}

listenHost<{ workspaceRoot?: string | null; binaryPath?: string; readPermissionPolicy?: string }>(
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
  } else if (action === 'toggle-mode') {
    const selected = get(agentStore).selectedAgent === 'plan' ? 'build' : 'plan';
    void setSelectedAgent(selected);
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

postReady();
void initializeAgent();
void ensureAgent();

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
      </>
    );
  }
  return (
    <>
      <AgentView />
      <DiffViewerOverlay />
    </>
  );
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<App />);
}
