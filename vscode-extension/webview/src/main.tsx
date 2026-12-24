import './styles/fonts.css';
import './styles/theme.css';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AgentView from './components/AgentView';
import AgentCenter from './components/AgentCenter';
import { initializeHostBridge } from './bootstrap';
import { listenHost, postReady, request } from './vscode';
import { get } from './lib/store';
import { agentStore } from './stores/agent';
import {
  abortCurrentSession,
  createSession,
  ensureAgent,
  initializeAgent,
  refreshCatalogs,
  refreshForms,
  refreshSessions,
  setSelectedAgent,
} from './lib/agent/controller';

initializeHostBridge();

function CenterView({ initialTab }: { initialTab: string }) {
  const [tab, setTab] = useState(initialTab);
  useEffect(() => {
    return listenHost<{ tab?: string }>('host/center-tab', (payload) => {
      if (payload?.tab) setTab(payload.tab);
    });
  }, []);
  return (
    <div className="center-shell">
      <AgentCenter
        visible
        initialTab={tab}
        onClose={() => {
          void request('host_close_center');
        }}
      />
    </div>
  );
}

function App() {
  const view = window.__MRCODE_VIEW__ ?? { kind: 'agent' as const };
  useEffect(() => {
    void initializeAgent();
    if (view.kind === 'center') {
      void initializeAgent().then(() => ensureAgent());
    }
    const disposeActions = listenHost<{ action?: string }>('host/action', (payload) => {
      const action = payload?.action;
      if (action === 'new-session') {
        void createSession(get(agentStore).selectedAgent);
      } else if (action === 'abort') {
        void abortCurrentSession();
      } else if (action === 'toggle-mode') {
        const current = get(agentStore).selectedAgent;
        void setSelectedAgent(current === 'plan' ? 'build' : 'plan');
      } else if (action === 'refresh') {
        void refreshSessions();
        void refreshCatalogs();
        void refreshForms();
      }
    });
    postReady();
    return disposeActions;
  }, [view.kind]);

  if (view.kind === 'center') {
    return <CenterView initialTab={view.tab ?? 'overview'} />;
  }
  return <AgentView />;
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<App />);
}
